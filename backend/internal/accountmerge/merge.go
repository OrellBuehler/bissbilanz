// Package accountmerge makes one account of two that belong to the same person.
package accountmerge

import (
	"context"
	"fmt"
	"slices"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/audit"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/config"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/foods"
	"github.com/OrellBuehler/bissbilanz/backend/internal/images"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
	"github.com/OrellBuehler/bissbilanz/backend/internal/signin"
	"github.com/OrellBuehler/bissbilanz/backend/internal/widgets"
)

// accounts is who stays and who goes, and whose row stays where both have one that
// only one can have.
type accounts struct{ kept, gone, winner, loser string }

// movedTables hold rows that change owner as they are.
var movedTables = []*db.Table{
	db.Uploads,
	db.Foods,
	db.FoodLabels,
	db.Recipes,
	db.RecipeLabels,
	db.Supplements,
	db.PlannedMeals,
	db.FoodEntries,
	db.ShoppingItems,
	db.FastingSessions,
	db.AITasks,
	db.ClaudeTaskMessages,
	db.ClaudeUsage,
	db.ChatConversations,
	db.ChatMessages,
	db.ChatToolCalls,
	db.ChatQueuedMessages,
	db.ChatMessageLog,
	db.PushSubscriptions,
	db.Passkeys,
}

// runTables hold work a server process may be doing right now; moved first, so
// nothing new can start.
var runTables = []*db.Table{db.ClaudeTaskRuns, db.ClaudeTaskCorrections, db.ChatRuns}

type keyed struct {
	table *db.Table
	// key is "" for a table with one row per account.
	key string
}

// keyedTables hold one row per account and key, so one of two has to go.
var keyedTables = []keyed{
	{db.UserGoals, ""},
	{db.UserPreferences, ""},
	{db.DayProperties, "date"},
	{db.WeightEntries, "entry_date"},
	{db.SleepEntries, "entry_date"},
	{db.ShoppingPrefs, "key"},
	{db.YearRecaps, "year"},
	{db.TrainingSessions, "id"},
	{db.TrainingPlans, "id"},
	{db.TrainingGoals, "id"},
	{db.TrainingExercises, "id"},
	{db.TrainingMeasurements, "id"},
	{db.CatalogAccess, "dataset_id"},
	{db.IdempotencyKeys, "key"},
}

// ruledTables have a rule of their own below.
var ruledTables = []*db.Table{
	db.FavoriteMealTimeframes,
	db.CustomMealTypes,
	db.Reminders,
	db.ClaudeAccess,
	db.Identities,
	db.LocalCredentials,
	db.TotpCredentials,
	db.RecoveryCodes,
}

type column struct {
	table *db.Table
	name  string
}

// referenceColumns say who did something, kept as the account that stays.
var referenceColumns = []column{
	{db.AdminAuditLog, "actor_user_id"},
	{db.AdminAuditLog, "target_user_id"},
	{db.ClaudeAccess, "granted_by"},
	{db.AppSettings, "updated_by"},
}

// droppedTables go with the account: its devices and assistants sign in again.
var droppedTables = []*db.Table{
	db.Sessions,
	db.OauthClients,
	db.OauthAuthorizations,
	db.OauthTokens,
	db.OauthAuthorizationCodes,
	db.WidgetInstallations,
	db.FoodEnrichmentJobs,
}

func exec(ctx context.Context, tx *db.Tx, statements ...db.Frag) error {
	for _, statement := range statements {
		if _, err := db.Exec(ctx, tx, statement); err != nil {
			return err
		}
	}
	return nil
}

func setOwner(table *db.Table, from, to string) db.Frag {
	return db.F("update "+table.Name+" set user_id = ? where user_id = ?", to, from)
}

func deleteOf(table *db.Table, userID string) db.Frag {
	return db.F("delete from "+table.Name+" where user_id = ?", userID)
}

func hasRows(ctx context.Context, tx *db.Tx, table *db.Table, userID string) (bool, error) {
	row, err := db.One[string](ctx, tx, db.F("select user_id from "+table.Name+" where user_id = ? limit 1", userID))
	return row != nil, err
}

func busy() error { return api.Fail(409, "The other account is busy, try again in a minute") }

func lockAccounts(ctx context.Context, tx *db.Tx, a accounts) (kept, gone *db.UsersRow, err error) {
	rows, err := db.All[db.UsersRow](ctx, tx, db.F("select ? from users where ? order by id asc for update",
		db.Users.Columns(""), db.In(db.Raw("id"), []string{a.kept, a.gone})))
	if err != nil {
		return nil, nil, err
	}
	for i := range rows {
		switch rows[i].ID {
		case a.kept:
			kept = &rows[i]
		case a.gone:
			gone = &rows[i]
		}
	}
	if kept == nil || gone == nil {
		return nil, nil, api.Fail(404, "Not found")
	}
	// Only the command line grants or takes admin rights.
	if gone.IsAdmin {
		return nil, nil, api.Fail(409, "An administrator's account cannot be deleted")
	}
	return kept, gone, nil
}

// moveRuns refuses while a job works for the other account: it would go on writing
// for one that no longer exists.
func moveRuns(ctx context.Context, tx *db.Tx, a accounts) error {
	type run struct {
		State string     `db:"state"`
		Until *time.Time `db:"until"`
	}
	var running []run
	for _, table := range runTables {
		state, until := "state", "lease_expires_at"
		if table == db.ChatRuns {
			state, until = "status", "heartbeat_at"
		}
		rows, err := db.All[run](ctx, tx, setOwner(table, a.gone, a.kept).
			Append(db.Raw("returning "+state+" as state, "+until+" as until")))
		if err != nil {
			return err
		}
		for _, row := range rows {
			if table == db.ChatRuns && row.Until != nil {
				stale := row.Until.Add(config.ChatStaleRun)
				row.Until = &stale
			}
			running = append(running, row)
		}
	}
	now := clock.Now()
	for _, row := range running {
		if row.State == "running" && row.Until != nil && row.Until.After(now) {
			return busy()
		}
	}
	return nil
}

// fillDays lets a day both accounts know keep the winner's values and take over
// what it lacks.
func fillDays(ctx context.Context, tx *db.Tx, a accounts) error {
	return exec(ctx, tx, db.F(`update day_properties set
		is_fasting_day = day_properties.is_fasting_day or other.is_fasting_day,
		notes = coalesce(day_properties.notes, other.notes),
		water_ml = coalesce(day_properties.water_ml, other.water_ml),
		activity_calories = coalesce(day_properties.activity_calories, other.activity_calories),
		activity_calories_source = case when day_properties.activity_calories is null
			then other.activity_calories_source else day_properties.activity_calories_source end,
		activity_note = coalesce(day_properties.activity_note, other.activity_note)
		from day_properties other
		where day_properties.user_id = ? and other.user_id = ? and day_properties.date = other.date`,
		a.winner, a.loser))
}

// keepTrainingOn is for workouts, which show only while the module is on: the settings
// that stay keep it on.
func keepTrainingOn(ctx context.Context, tx *db.Tx, a accounts) error {
	return exec(ctx, tx, db.F(`update user_preferences set training_enabled = true from user_preferences other
		where user_preferences.user_id = ? and other.user_id = ? and other.training_enabled = true`, a.winner, a.loser))
}

// reopenSharedRecaps lets a finished review of a year both accounts logged in be
// calculated again: it is only half of it.
func reopenSharedRecaps(ctx context.Context, tx *db.Tx, a accounts) error {
	loggedBy := func(userID string) db.Frag {
		return db.F(`exists (select id from food_entries where food_entries.user_id = ?
			and food_entries.date >= make_date(year_recaps.year, 1, 1)
			and food_entries.date <= make_date(year_recaps.year, 12, 31))`, userID)
	}
	return exec(ctx, tx, db.F("update year_recaps set finalized_at = null where ?", db.And(
		db.In(db.Raw("year_recaps.user_id"), []string{a.kept, a.gone}), loggedBy(a.kept), loggedBy(a.gone))))
}

func moveKeyed(ctx context.Context, tx *db.Tx, a accounts) error {
	for _, k := range keyedTables {
		name := k.table.Name
		if k.key != "" {
			if err := exec(ctx, tx, db.F("delete from "+name+" where user_id = ? and "+k.key+
				" in (select "+k.key+" from "+name+" where user_id = ?)", a.loser, a.winner)); err != nil {
				return err
			}
		} else {
			has, err := hasRows(ctx, tx, k.table, a.winner)
			if err != nil {
				return err
			}
			if has {
				if err := exec(ctx, tx, deleteOf(k.table, a.loser)); err != nil {
					return err
				}
			}
		}
		if err := exec(ctx, tx, setOwner(k.table, a.gone, a.kept)); err != nil {
			return err
		}
	}
	return nil
}

// moveMealTypes keeps one account's set of meal windows as a whole, since windows of
// one account may not overlap, and one meal type per name.
func moveMealTypes(ctx context.Context, tx *db.Tx, a accounts) error {
	has, err := hasRows(ctx, tx, db.FavoriteMealTimeframes, a.winner)
	if err != nil {
		return err
	}
	if has {
		if err := exec(ctx, tx, deleteOf(db.FavoriteMealTimeframes, a.loser)); err != nil {
			return err
		}
	}
	types, err := db.All[db.CustomMealTypesRow](ctx, tx, db.F(
		"select ? from custom_meal_types where ? order by sort_order asc, id asc",
		db.CustomMealTypes.Columns(""), db.In(db.Raw("user_id"), []string{a.winner, a.loser})))
	if err != nil {
		return err
	}
	kept := map[string]string{}
	for _, t := range types {
		if _, taken := kept[t.Name]; t.UserID == a.winner && !taken {
			kept[t.Name] = t.ID
		}
	}
	for _, t := range types {
		same, doubled := kept[t.Name]
		if t.UserID != a.loser || !doubled {
			continue
		}
		if err := exec(ctx, tx,
			db.F("update favorite_meal_timeframes set custom_meal_type_id = ? where custom_meal_type_id = ?", same, t.ID),
			db.F("delete from custom_meal_types where id = ?", t.ID)); err != nil {
			return err
		}
	}
	return exec(ctx, tx, setOwner(db.CustomMealTypes, a.gone, a.kept), setOwner(db.FavoriteMealTimeframes, a.gone, a.kept))
}

// moveReminders drops the loser's where the winner has the same one: it would ring twice.
func moveReminders(ctx context.Context, tx *db.Tx, a accounts) error {
	rows, err := db.All[db.RemindersRow](ctx, tx, db.F("select ? from reminders where ? order by id asc",
		db.Reminders.Columns(""), db.In(db.Raw("user_id"), []string{a.winner, a.loser})))
	if err != nil {
		return err
	}
	same := func(r db.RemindersRow) string {
		weekdays := slices.Sorted(slices.Values(r.Weekdays))
		return string(js.Stringify([]any{r.Kind, r.MealType, r.Time, weekdays}))
	}
	kept := map[string]bool{}
	for _, r := range rows {
		if r.UserID == a.winner {
			kept[same(r)] = true
		}
	}
	var doubled []string
	for _, r := range rows {
		if r.UserID == a.loser && kept[same(r)] {
			doubled = append(doubled, r.ID)
		}
	}
	if len(doubled) > 0 {
		if err := exec(ctx, tx, db.F("delete from reminders where ?", db.In(db.Raw("id"), doubled))); err != nil {
			return err
		}
	}
	return exec(ctx, tx, setOwner(db.Reminders, a.gone, a.kept))
}

func moveAssistantAccess(ctx context.Context, tx *db.Tx, a accounts) error {
	type access struct {
		UserID  string `db:"user_id"`
		Enabled bool   `db:"enabled"`
	}
	rows, err := db.All[access](ctx, tx, db.F("select user_id, enabled from claude_access where ? order by user_id asc",
		db.In(db.Raw("user_id"), []string{a.kept, a.gone})))
	if err != nil {
		return err
	}
	if len(rows) == 2 {
		kept, gone := rows[0], rows[1]
		if kept.UserID != a.kept {
			kept, gone = gone, kept
		}
		drop := a.gone
		if !kept.Enabled && gone.Enabled {
			drop = a.kept
		}
		if err := exec(ctx, tx, deleteOf(db.ClaudeAccess, drop)); err != nil {
			return err
		}
	}
	return exec(ctx, tx, setOwner(db.ClaudeAccess, a.gone, a.kept))
}

// moveSignIn never changes how the account that stays signs in; it only gains ways.
func moveSignIn(ctx context.Context, tx *db.Tx, a accounts) error {
	username, err := db.One[string](ctx, tx, db.F("select id from identities where user_id = ? and provider = ? limit 1",
		a.kept, signin.LocalProvider))
	if err != nil {
		return err
	}
	if username != nil {
		err = exec(ctx, tx, db.F("delete from identities where user_id = ? and provider = ?", a.gone, signin.LocalProvider))
	} else {
		err = exec(ctx, tx, deleteOf(db.LocalCredentials, a.kept), setOwner(db.LocalCredentials, a.gone, a.kept))
	}
	if err != nil {
		return err
	}
	if err := exec(ctx, tx, setOwner(db.Identities, a.gone, a.kept)); err != nil {
		return err
	}
	factors, err := db.All[string](ctx, tx, db.F(
		"select user_id from totp_credentials where ? and confirmed_at is not null order by user_id asc",
		db.In(db.Raw("user_id"), []string{a.kept, a.gone})))
	if err != nil {
		return err
	}
	if len(factors) != 1 || factors[0] != a.gone {
		return nil
	}
	for _, table := range []*db.Table{db.TotpCredentials, db.RecoveryCodes} {
		if err := exec(ctx, tx, deleteOf(table, a.kept), setOwner(table, a.gone, a.kept)); err != nil {
			return err
		}
	}
	return nil
}

const pairsPerStatement = 1000

type foodPair struct {
	KeeperID string `db:"keeper_id"`
	SourceID string `db:"source_id"`
}

// foldIdenticalFoods makes one of two foods that are the same in every field, such as
// those of a package both accounts imported. There can be thousands, so they are folded
// in bulk; a food takes in one other at most.
func foldIdenticalFoods(ctx context.Context, tx *db.Tx, a accounts) error {
	fields := func(table string) db.Frag {
		return db.Raw("to_jsonb(" + table + ") - array['id', 'user_id', 'created_at', 'updated_at', 'server_modified_at', 'off_checked_at']")
	}
	same, err := db.All[foodPair](ctx, tx, db.F(`select foods.id as keeper_id, other.id as source_id
		from foods inner join foods other on other.name = foods.name and ? = ?
		where foods.user_id = ? and other.user_id = ? order by foods.id asc, other.id asc`,
		fields("foods"), fields("other"), a.winner, a.loser))
	if err != nil {
		return err
	}
	taken := map[string]bool{}
	pairs := []foodPair{}
	for _, pair := range same {
		if taken[pair.KeeperID] || taken[pair.SourceID] {
			continue
		}
		taken[pair.KeeperID], taken[pair.SourceID] = true, true
		pairs = append(pairs, pair)
	}
	for part := range slices.Chunk(pairs, pairsPerStatement) {
		values := make([]db.Frag, len(part))
		sources := make([]string, len(part))
		for i, pair := range part {
			values[i] = db.F("(?::uuid, ?::uuid)", pair.KeeperID, pair.SourceID)
			sources[i] = pair.SourceID
		}
		pair := db.F("(values ?) as pair (keeper_id, source_id)", db.Join(", ", values...))
		for _, table := range []string{"food_entries", "planned_meals", "recipe_ingredients", "supplement_ingredients"} {
			if err := exec(ctx, tx, db.F("update "+table+" set food_id = pair.keeper_id from ? where "+table+".food_id = pair.source_id",
				pair)); err != nil {
				return err
			}
		}
		if err := exec(ctx, tx,
			db.F(`insert into food_labels (food_id, user_id, label, source, confidence)
				select pair.keeper_id, ?::uuid, food_labels.label, food_labels.source, food_labels.confidence
				from food_labels join ? on food_labels.food_id = pair.source_id
				on conflict (food_id, label) do nothing`, a.winner, pair),
			db.F("delete from foods where ?", db.In(db.Raw("id"), sources))); err != nil {
			return err
		}
	}
	return nil
}

// pairBarcodes takes the barcode from the loser's food where the winner has it, since an
// account has a barcode once, and returns the pairs that become one food.
func pairBarcodes(ctx context.Context, tx *db.Tx, a accounts) ([]foodPair, error) {
	type pairOfKinds struct {
		foodPair
		KeeperKind string `db:"keeper_kind"`
		SourceKind string `db:"source_kind"`
	}
	pairs, err := db.All[pairOfKinds](ctx, tx, db.F(`select foods.id as keeper_id, other.id as source_id,
		foods.kind as keeper_kind, other.kind as source_kind
		from foods inner join foods other on other.barcode = foods.barcode
		where foods.user_id = ? and other.user_id = ? order by foods.barcode asc`, a.winner, a.loser))
	if err != nil {
		return nil, err
	}
	if err := exec(ctx, tx, db.F(`update foods set barcode = null where user_id = ? and barcode in
		(select barcode from foods where user_id = ? and barcode is not null)`, a.loser, a.winner)); err != nil {
		return nil, err
	}
	var same []foodPair
	for _, pair := range pairs {
		if pair.KeeperKind == pair.SourceKind {
			same = append(same, pair.foodPair)
		}
	}
	return same, nil
}

func first[T any](a, b *T) *T {
	if a != nil {
		return a
	}
	return b
}

// earlier is nil when neither account says when it was made.
func earlier(a, b *time.Time) *time.Time {
	if a != nil && b != nil && b.Before(*a) {
		return b
	}
	return first(a, b)
}

// Choice is AdminUserMerge.
type Choice struct {
	OtherID string `json:"otherId"`
	Prefer  string `json:"prefer"`
}

// Merge is mergeAccounts: everything the other account holds moves into keptID and it is
// deleted, or nothing changes. Prefer only decides whose value counts where both have one
// (goals, settings, the weight of a day). Every table that names a user is in one of the
// lists above; a test fails on one that is not.
func Merge(ctx context.Context, actor audit.Actor, keptID string, choice Choice) error {
	goneID := choice.OtherID
	if keptID == goneID {
		return api.Fail(400, "Choose another account")
	}
	a := accounts{kept: keptID, gone: goneID, winner: keptID, loser: goneID}
	if choice.Prefer != "this" {
		a.winner, a.loser = goneID, keptID
	}
	var pictures []string
	err := app.DB().Tx(ctx, func(tx *db.Tx) error {
		kept, gone, err := lockAccounts(ctx, tx, a)
		if err != nil {
			return err
		}
		providers, err := db.All[string](ctx, tx, db.F(
			"select distinct provider from identities where user_id = ? order by provider asc", goneID))
		if err != nil {
			return err
		}
		for _, step := range []func(context.Context, *db.Tx, accounts) error{
			moveRuns, reopenSharedRecaps, fillDays, keepTrainingOn, moveKeyed, moveMealTypes, moveReminders,
			moveAssistantAccess, moveSignIn, foldIdenticalFoods,
		} {
			if err := step(ctx, tx, a); err != nil {
				return err
			}
		}
		pairs, err := pairBarcodes(ctx, tx, a)
		if err != nil {
			return err
		}
		for _, table := range movedTables {
			if err := exec(ctx, tx, setOwner(table, goneID, keptID)); err != nil {
				return err
			}
		}
		for _, pair := range pairs {
			_, orphaned, err := foods.MergeIn(ctx, tx, keptID, foods.MergeInput{KeeperID: pair.KeeperID, SourceIDs: []string{pair.SourceID}})
			if err != nil {
				return err
			}
			pictures = append(pictures, orphaned...)
		}
		for _, c := range referenceColumns {
			if err := exec(ctx, tx, db.F(fmt.Sprintf("update %s set %s = ? where %s = ?", c.table.Name, c.name, c.name), keptID, goneID)); err != nil {
				return err
			}
		}
		locale := first(kept.Locale, gone.Locale)
		if a.winner == goneID {
			locale = first(gone.Locale, kept.Locale)
		}
		err = exec(ctx, tx, db.F("delete from users where id = ?", goneID),
			db.F("update users set ? where id = ?", db.UpdateSet(db.Users, js.NewObject(
				"email", first(kept.Email, gone.Email),
				"name", first(kept.Name, gone.Name),
				"avatarUrl", first(kept.AvatarURL, gone.AvatarURL),
				"infomaniakSub", first(kept.InfomaniakSub, gone.InfomaniakSub),
				"locale", locale,
				"createdAt", earlier(kept.CreatedAt, gone.CreatedAt),
				"updatedAt", clock.Now())), keptID))
		if err != nil {
			return err
		}
		return audit.Write(ctx, tx, audit.Entry{
			Actor:        actor,
			Action:       "account.merge",
			TargetUserID: &keptID,
			Before:       js.NewObject("mergedId", goneID, "providers", providers),
			After:        js.NewObject("prefer", choice.Prefer),
		})
	})
	if err != nil {
		// One of the two accounts was saving something at the same moment.
		if e := db.PgError(err); e != nil && e.Code == "40P01" {
			return busy()
		}
		return err
	}
	widgets.Notify(keptID, "")
	images.UnlinkUploads(ctx, pictures, keptID)
	return nil
}
