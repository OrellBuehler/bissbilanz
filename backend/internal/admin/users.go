package admin

import (
	"context"
	"slices"
	"strings"
	"time"

	"github.com/OrellBuehler/bissbilanz/backend/internal/api"
	"github.com/OrellBuehler/bissbilanz/backend/internal/app"
	"github.com/OrellBuehler/bissbilanz/backend/internal/claude"
	"github.com/OrellBuehler/bissbilanz/backend/internal/clock"
	"github.com/OrellBuehler/bissbilanz/backend/internal/db"
	"github.com/OrellBuehler/bissbilanz/backend/internal/js"
)

// UserListOptions is AdminUserListOptions.
type UserListOptions struct {
	Q      *string `json:"q"`
	Access string  `json:"access"`
	Sort   string  `json:"sort"`
	Order  string  `json:"order"`
	Limit  float64 `json:"limit"`
	Offset float64 `json:"offset"`
}

type userClaude struct {
	Enabled            bool     `json:"enabled"`
	MonthlyBudgetUSD   *float64 `json:"monthlyBudgetUsd"`
	EffectiveBudgetUSD float64  `json:"effectiveBudgetUsd"`
	MonthSpendUSD      float64  `json:"monthSpendUsd"`
	MonthCalls         float64  `json:"monthCalls"`
	Note               *string  `json:"note"`
	Model              *string  `json:"model"`
	FallbackModels     []string `json:"fallbackModels"`
	TaskModel          *string  `json:"taskModel"`
	TaskFallbackModels []string `json:"taskFallbackModels"`
	EffectiveModel     string   `json:"effectiveModel"`
	EffectiveTaskModel string   `json:"effectiveTaskModel"`
}

// User is AdminUserRowData.
type User struct {
	ID              string     `json:"id"`
	Name            *string    `json:"name"`
	Email           *string    `json:"email"`
	AvatarURL       *string    `json:"avatarUrl"`
	IsAdmin         bool       `json:"isAdmin"`
	Providers       []string   `json:"providers"`
	CreatedAt       *string    `json:"createdAt"`
	LastActiveAt    *string    `json:"lastActiveAt"`
	EntryCount      float64    `json:"entryCount"`
	OpenAITaskCount float64    `json:"openAiTaskCount"`
	Claude          userClaude `json:"claude"`
}

type userRow struct {
	ID            string     `db:"id"`
	Name          *string    `db:"name"`
	Email         *string    `db:"email"`
	AvatarURL     *string    `db:"avatar_url"`
	IsAdmin       bool       `db:"is_admin"`
	InfomaniakSub *string    `db:"infomaniak_sub"`
	CreatedAt     *time.Time `db:"created_at"`
	LastActiveMs  *float64   `db:"last_active_ms"`
	EntryCount    float64    `db:"entry_count"`
	OpenTasks     float64    `db:"open_tasks"`

	AccessEnabled            *bool    `db:"access_enabled"`
	AccessBudget             *float64 `db:"access_budget"`
	AccessNote               *string  `db:"access_note"`
	AccessModel              *string  `db:"access_model"`
	AccessFallbackModels     []string `db:"access_fallback_models"`
	AccessTaskModel          *string  `db:"access_task_model"`
	AccessTaskFallbackModels []string `db:"access_task_fallback_models"`

	MonthSpendUSD float64 `db:"month_spend_usd"`
	MonthCalls    float64 `db:"month_calls"`
}

const (
	entryCountSQL   = `(SELECT count(*) FROM "food_entries" WHERE "food_entries"."user_id" = "users"."id")`
	openTaskSQL     = `(SELECT count(*) FROM "ai_tasks" WHERE "ai_tasks"."user_id" = "users"."id" AND "ai_tasks"."status" = 'pending')`
	lastActiveMsSQL = `(extract(epoch FROM greatest((SELECT max("sessions"."created_at") FROM "sessions" WHERE "sessions"."user_id" = "users"."id"), (SELECT max("food_entries"."created_at") FROM "food_entries" WHERE "food_entries"."user_id" = "users"."id"), (SELECT max("ai_tasks"."created_at") FROM "ai_tasks" WHERE "ai_tasks"."user_id" = "users"."id"))) * 1000)`
	userJoin        = ` from users left join claude_access on claude_access.user_id = users.id`
)

var (
	monthSpendSQL = claude.MonthSpendUSDSQL(`"users"."id"`)
	monthCallsSQL = claude.MonthCallsSQL(`"users"."id"`)

	userSelect = `select users.id, users.name, users.email, users.avatar_url, users.is_admin, users.infomaniak_sub, users.created_at, ` +
		lastActiveMsSQL + ` as last_active_ms, ` + entryCountSQL + ` as entry_count, ` + openTaskSQL + ` as open_tasks, ` +
		`claude_access.enabled as access_enabled, claude_access.monthly_budget_usd as access_budget, claude_access.note as access_note, ` +
		`claude_access.model as access_model, claude_access.fallback_models as access_fallback_models, ` +
		`claude_access.task_model as access_task_model, claude_access.task_fallback_models as access_task_fallback_models, ` +
		monthSpendSQL + ` as month_spend_usd, ` + monthCallsSQL + ` as month_calls` + userJoin

	sortSQL = map[string]string{
		"createdAt":     `"users"."created_at"`,
		"lastActiveAt":  lastActiveMsSQL,
		"name":          `lower("users"."name")`,
		"email":         `lower("users"."email")`,
		"monthSpendUsd": monthSpendSQL,
		"entryCount":    entryCountSQL,
	}
)

var likeEscaper = strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`)

func listFilters(o UserListOptions) db.Frag {
	var search, access db.Frag
	if o.Q != nil {
		if needle := js.Trim(*o.Q); needle != "" {
			pattern := "%" + likeEscaper.Replace(needle) + "%"
			search = db.Or(db.F("users.name ilike ?", pattern), db.F("users.email ilike ?", pattern))
		}
	}
	switch o.Access {
	case "enabled":
		access = db.F("claude_access.enabled = ?", true)
	case "disabled":
		access = db.Raw("coalesce(claude_access.enabled, false) = false")
	}
	return db.Where(search, access)
}

func orEmpty(list []string) []string {
	if list == nil {
		return []string{}
	}
	return list
}

func (r *userRow) choice() *claude.ModelChoice {
	return &claude.ModelChoice{Model: r.AccessModel, FallbackModels: orEmpty(r.AccessFallbackModels),
		TaskModel: r.AccessTaskModel, TaskFallbackModels: orEmpty(r.AccessTaskFallbackModels)}
}

// prepareRows reads the default list, with the catalog loaded for it and the
// lists of these users.
func prepareRows(ctx context.Context, rows []userRow) ([]string, error) {
	defaults, err := claude.DefaultModels(ctx, app.DB())
	if err != nil {
		return nil, err
	}
	ids := slices.Clone(defaults)
	for i := range rows {
		ids = append(ids, claude.ListedIDs(rows[i].choice())...)
	}
	return defaults, claude.PrepareModels(ctx, ids)
}

func providersByUser(ctx context.Context, rows []userRow) (map[string][]string, error) {
	out := map[string][]string{}
	add := func(userID, provider string) {
		if !slices.Contains(out[userID], provider) {
			out[userID] = append(out[userID], provider)
		}
	}
	if len(rows) > 0 {
		ids := make([]string, len(rows))
		for i, row := range rows {
			ids[i] = row.ID
		}
		type identity struct {
			UserID   string `db:"user_id"`
			Provider string `db:"provider"`
		}
		found, err := db.All[identity](ctx, app.DB(), db.F("select user_id, provider from identities where ?",
			db.In(db.Raw("user_id"), ids)))
		if err != nil {
			return nil, err
		}
		for _, f := range found {
			add(f.UserID, f.Provider)
		}
	}
	for _, row := range rows {
		if row.InfomaniakSub != nil && *row.InfomaniakSub != "" {
			add(row.ID, "infomaniak")
		}
	}
	return out, nil
}

func toUser(row *userRow, providers, defaults []string) User {
	choice := row.choice()
	sorted := orEmpty(slices.Clone(providers))
	slices.SortFunc(sorted, js.Compare)
	user := User{
		ID: row.ID, Name: row.Name, Email: row.Email, AvatarURL: row.AvatarURL, IsAdmin: row.IsAdmin,
		Providers: sorted, CreatedAt: isoOrNil(row.CreatedAt, js.ISOString),
		EntryCount: row.EntryCount, OpenAITaskCount: row.OpenTasks,
		Claude: userClaude{
			Enabled:            row.AccessEnabled != nil && *row.AccessEnabled,
			MonthlyBudgetUSD:   row.AccessBudget,
			EffectiveBudgetUSD: claude.EffectiveUserBudgetUSD(row.AccessBudget),
			MonthSpendUSD:      row.MonthSpendUSD,
			MonthCalls:         row.MonthCalls,
			Note:               row.AccessNote,
			Model:              choice.Model,
			FallbackModels:     choice.FallbackModels,
			TaskModel:          choice.TaskModel,
			TaskFallbackModels: choice.TaskFallbackModels,
			EffectiveModel:     claude.LeadingModel(claude.ModelList(choice, claude.ChatModels, defaults)),
			EffectiveTaskModel: claude.LeadingModel(claude.ModelList(choice, claude.TaskModels, defaults)),
		},
	}
	if row.LastActiveMs != nil {
		at := js.ISOString(js.FromMillis(*row.LastActiveMs))
		user.LastActiveAt = &at
	}
	return user
}

func toUsers(ctx context.Context, rows []userRow) ([]User, error) {
	providers, err := providersByUser(ctx, rows)
	if err != nil {
		return nil, err
	}
	defaults, err := prepareRows(ctx, rows)
	if err != nil {
		return nil, err
	}
	out := make([]User, len(rows))
	for i := range rows {
		out[i] = toUser(&rows[i], providers[rows[i].ID], defaults)
	}
	return out, nil
}

// UserList is the answer of ListUsers.
type UserList struct {
	Users []User  `json:"users"`
	Total float64 `json:"total"`
}

// ListUsers is listAdminUsers.
func ListUsers(ctx context.Context, options UserListOptions) (*UserList, error) {
	where := listFilters(options)
	direction := "DESC"
	if options.Order == "asc" {
		direction = "ASC"
	}
	rows, err := db.All[userRow](ctx, app.DB(), db.F(userSelect+" ? order by "+sortSQL[options.Sort]+" "+direction+
		" NULLS LAST, users.id limit ? offset ?", where, options.Limit, options.Offset))
	if err != nil {
		return nil, err
	}
	total, err := db.One[float64](ctx, app.DB(), db.F("select count(*)"+userJoin+" ?", where))
	if err != nil {
		return nil, err
	}
	users, err := toUsers(ctx, rows)
	if err != nil {
		return nil, err
	}
	out := &UserList{Users: users}
	if total != nil {
		out.Total = *total
	}
	return out, nil
}

// GetUser is getAdminUser, nil for no such user.
func GetUser(ctx context.Context, id string) (*User, error) {
	rows, err := db.All[userRow](ctx, app.DB(), db.F(userSelect+" where users.id = ?", id))
	if err != nil || len(rows) == 0 {
		return nil, err
	}
	users, err := toUsers(ctx, rows[:1])
	if err != nil {
		return nil, err
	}
	return &users[0], nil
}

// ModelOption is AdminModelOption.
type ModelOption struct {
	ID             string  `json:"id" db:"-"`
	Label          string  `json:"label"`
	InputPerMtok   float64 `json:"inputUsdPerMtok"`
	OutputPerMtok  float64 `json:"outputUsdPerMtok"`
	Provider       string  `json:"provider"`
	SupportsImages bool    `json:"supportsImages"`
	Available      bool    `json:"available"`
}

// AssignableModels is assignableModels: Anthropic's from the code, then the
// enabled catalog models.
func AssignableModels(ctx context.Context) ([]ModelOption, error) {
	catalog, err := db.All[db.AIModelsRow](ctx, app.DB(), db.F(
		"select ? from ai_models where enabled = ? order by provider asc, label asc", db.AIModels.Columns(""), true))
	if err != nil {
		return nil, err
	}
	out := []ModelOption{}
	for _, m := range claude.Models {
		out = append(out, ModelOption{ID: m.ID, Label: m.Label, InputPerMtok: m.InputPerMtok, OutputPerMtok: m.OutputPerMtok,
			Provider: claude.Anthropic, SupportsImages: true, Available: claude.Configured()})
	}
	for _, row := range catalog {
		out = append(out, ModelOption{ID: row.ID, Label: row.Label, InputPerMtok: row.InputUSDPerMtok,
			OutputPerMtok: row.OutputUSDPerMtok, Provider: claude.OpenRouter, SupportsImages: row.SupportsImages,
			Available: claude.OpenRouterConfigured()})
	}
	return out, nil
}

type dayUsage struct {
	Date    string  `json:"date" db:"date"`
	CostUSD float64 `json:"costUsd" db:"cost_usd"`
	Calls   float64 `json:"calls" db:"calls"`
}

type recentCall struct {
	ID                       string    `json:"id" db:"id"`
	CreatedAt                time.Time `json:"createdAt" db:"created_at"`
	Feature                  string    `json:"feature" db:"feature"`
	Model                    string    `json:"model" db:"model"`
	Status                   string    `json:"status" db:"status"`
	InputTokens              float64   `json:"inputTokens" db:"input_tokens"`
	OutputTokens             float64   `json:"outputTokens" db:"output_tokens"`
	CacheReadInputTokens     float64   `json:"cacheReadInputTokens" db:"cache_read_input_tokens"`
	CacheCreationInputTokens float64   `json:"cacheCreationInputTokens" db:"cache_creation_input_tokens"`
	CostUSD                  float64   `json:"costUsd" db:"cost"`
	ErrorCode                *string   `json:"errorCode" db:"error_code"`
	AITaskID                 *string   `json:"aiTaskId" db:"ai_task_id"`
	AITaskStatus             *string   `json:"aiTaskStatus" db:"ai_task_status"`
}

type auditRow struct {
	ID         string    `db:"id"`
	CreatedAt  time.Time `db:"created_at"`
	Action     string    `db:"action"`
	ActorLabel string    `db:"actor_label"`
	Before     any       `db:"before"`
	After      any       `db:"after"`
}

type auditView struct {
	ID         string     `json:"id"`
	CreatedAt  string     `json:"createdAt"`
	Action     string     `json:"action"`
	ActorLabel string     `json:"actorLabel"`
	Before     *js.Object `json:"before"`
	After      *js.Object `json:"after"`
}

// UserDetail is the answer of GetUserDetail.
type UserDetail struct {
	User              User          `json:"user"`
	DailyUsage        []dayUsage    `json:"dailyUsage"`
	RecentCalls       []recentCall  `json:"recentCalls"`
	AuditLog          []auditView   `json:"auditLog"`
	Models            []ModelOption `json:"models"`
	DefaultModels     []string      `json:"defaultModels"`
	DefaultModel      string        `json:"defaultModel"`
	DefaultModelLabel string        `json:"defaultModelLabel"`
}

func payload(value any) *js.Object {
	o, _ := value.(*js.Object)
	return o
}

const day = 24 * time.Hour

// GetUserDetail is getAdminUserDetail.
func GetUserDetail(ctx context.Context, id string, days int) (*UserDetail, error) {
	user, err := GetUser(ctx, id)
	if err != nil {
		return nil, err
	}
	if user == nil {
		return nil, api.Fail(404, "Not found")
	}
	rangeStart := clock.Now().UTC().Truncate(day).Add(-time.Duration(days-1) * day)

	const dayColumn = `to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD')`
	usage, err := db.All[dayUsage](ctx, app.DB(), db.F(
		"select "+dayColumn+" as date, "+claude.SpentUSDSQL+" as cost_usd, count(*) as calls from claude_usage"+
			" where (claude_usage.user_id = ? and claude_usage.created_at >= ?) group by "+dayColumn, id, rangeStart))
	if err != nil {
		return nil, err
	}
	calls, err := db.All[recentCall](ctx, app.DB(), db.F(`
		select claude_usage.id, claude_usage.created_at, claude_usage.feature, claude_usage.model, claude_usage.status,
			claude_usage.input_tokens, claude_usage.output_tokens, claude_usage.cache_read_input_tokens,
			claude_usage.cache_creation_input_tokens,
			CASE WHEN claude_usage.status = 'reserved' THEN claude_usage.reserved_usd ELSE claude_usage.cost_usd END as cost,
			claude_usage.error_code, claude_usage.ai_task_id, ai_tasks.status as ai_task_status
		from claude_usage left join ai_tasks on ai_tasks.id = claude_usage.ai_task_id
		where claude_usage.user_id = ?
		order by claude_usage.created_at desc, claude_usage.id desc limit ?`, id, 50))
	if err != nil {
		return nil, err
	}
	entries, err := db.All[auditRow](ctx, app.DB(), db.F(`
		select id, created_at, action, actor_label, before, after from admin_audit_log
		where target_user_id = ? order by created_at desc, id desc limit ?`, id, 50))
	if err != nil {
		return nil, err
	}
	models, err := AssignableModels(ctx)
	if err != nil {
		return nil, err
	}
	defaults, err := claude.DefaultModels(ctx, app.DB())
	if err != nil {
		return nil, err
	}
	defaultModel := claude.LeadingModel(claude.ModelList(nil, claude.ChatModels, defaults))

	byDay := map[string]dayUsage{}
	for _, row := range usage {
		byDay[row.Date] = row
	}
	daily := make([]dayUsage, days)
	for i := range daily {
		date := rangeStart.Add(time.Duration(i) * day).Format("2006-01-02")
		daily[i] = dayUsage{Date: date, CostUSD: byDay[date].CostUSD, Calls: byDay[date].Calls}
	}
	log := make([]auditView, len(entries))
	for i, entry := range entries {
		log[i] = auditView{entry.ID, js.ISOString(entry.CreatedAt), entry.Action, entry.ActorLabel,
			payload(entry.Before), payload(entry.After)}
	}
	return &UserDetail{
		User: *user, DailyUsage: daily, RecentCalls: calls, AuditLog: log, Models: models,
		DefaultModels: defaults, DefaultModel: defaultModel, DefaultModelLabel: claude.ModelLabel(defaultModel),
	}, nil
}

type topUser struct {
	UserID   *string `json:"userId" db:"user_id"`
	Name     *string `json:"name" db:"name"`
	Email    *string `json:"email" db:"email"`
	SpendUSD float64 `json:"spendUsd" db:"spend_usd"`
	Calls    float64 `json:"calls" db:"calls"`
}

type runCounts struct {
	Queued             float64 `json:"queued" db:"queued"`
	Running            float64 `json:"running" db:"running"`
	RetryWait          float64 `json:"retryWait" db:"retry_wait"`
	Blocked            float64 `json:"blocked" db:"blocked"`
	Proposed           float64 `json:"proposed" db:"proposed"`
	DismissedThisMonth float64 `json:"dismissedThisMonth" db:"dismissed_this_month"`
}

// Overview is the answer of ClaudeOverview.
type Overview struct {
	Configured           bool                   `json:"configured"`
	OpenRouterConfigured bool                   `json:"openRouterConfigured"`
	Enabled              bool                   `json:"enabled"`
	Model                string                 `json:"model"`
	DefaultModels        []string               `json:"defaultModels"`
	ChatMaxOutputTokens  float64                `json:"chatMaxOutputTokens"`
	Models               []ModelOption          `json:"models"`
	MonthStart           string                 `json:"monthStart"`
	GlobalBudgetUSD      float64                `json:"globalBudgetUsd"`
	DefaultUserBudgetUSD float64                `json:"defaultUserBudgetUsd"`
	MonthSpendUSD        float64                `json:"monthSpendUsd"`
	MonthCalls           float64                `json:"monthCalls"`
	SpendByProvider      []claude.ProviderSpend `json:"spendByProvider"`
	OpenReservations     float64                `json:"openReservations"`
	TopUsers             []topUser              `json:"topUsers"`
	Runs                 runCounts              `json:"runs"`
}

// ClaudeOverview is getClaudeOverview.
func ClaudeOverview(ctx context.Context) (*Overview, error) {
	cfg := app.Config().Claude
	out := &Overview{
		Configured: cfg.Configured, OpenRouterConfigured: claude.OpenRouterConfigured(),
		GlobalBudgetUSD: cfg.GlobalMonthlyBudgetUSD, DefaultUserBudgetUSD: cfg.DefaultUserBudgetUSD,
		TopUsers: []topUser{},
	}
	var err error
	if out.Enabled, err = claude.Enabled(ctx, app.DB()); err != nil {
		return nil, err
	}
	spend, err := claude.MonthSpend(ctx, app.DB(), "")
	if err != nil {
		return nil, err
	}
	out.MonthSpendUSD, out.MonthCalls = spend.SpendUSD, spend.Calls
	if out.SpendByProvider, err = claude.MonthSpendByProvider(ctx, app.DB()); err != nil {
		return nil, err
	}
	if out.Models, err = AssignableModels(ctx); err != nil {
		return nil, err
	}
	if out.DefaultModels, err = claude.DefaultModels(ctx, app.DB()); err != nil {
		return nil, err
	}
	if out.ChatMaxOutputTokens, err = claude.ChatMaxOutputTokens(ctx, app.DB()); err != nil {
		return nil, err
	}
	monthStart, err := db.One[float64](ctx, app.DB(), db.Raw(
		"SELECT extract(epoch FROM "+claude.MonthStartSQL+") * 1000 AS ms"))
	if err != nil {
		return nil, err
	}
	out.MonthStart = js.ISOString(js.FromMillis(*monthStart))
	open, err := db.One[float64](ctx, app.DB(), db.F("select count(*) from claude_usage where status = ?", "reserved"))
	if err != nil {
		return nil, err
	}
	out.OpenReservations = *open
	top, err := db.All[topUser](ctx, app.DB(), db.F(
		"select claude_usage.user_id, users.name, users.email, "+claude.SpentUSDSQL+" as spend_usd, count(*) as calls"+
			" from claude_usage left join users on users.id = claude_usage.user_id"+
			" where claude_usage.created_at >= "+claude.MonthStartSQL+
			" group by claude_usage.user_id, users.name, users.email"+
			" order by "+claude.SpentUSDSQL+" DESC, claude_usage.user_id limit ?", 5))
	if err != nil {
		return nil, err
	}
	for _, row := range top {
		if row.SpendUSD > 0 {
			out.TopUsers = append(out.TopUsers, row)
		}
	}
	state := func(name string) string {
		return "count(*) FILTER (WHERE claude_task_runs.state = '" + name + "')"
	}
	runs, err := db.One[runCounts](ctx, app.DB(), db.Raw("select "+
		state("queued")+" as queued, "+state("running")+" as running, "+state("retry_wait")+" as retry_wait, "+
		state("blocked")+" as blocked, "+state("proposed")+" as proposed, "+
		"count(*) FILTER (WHERE claude_task_runs.state = 'dismissed' AND claude_task_runs.updated_at >= "+
		claude.MonthStartSQL+") as dismissed_this_month from claude_task_runs"))
	if err != nil {
		return nil, err
	}
	out.Runs = *runs
	if err := claude.PrepareModels(ctx, out.DefaultModels); err != nil {
		return nil, err
	}
	out.Model = claude.LeadingModel(claude.ModelList(nil, claude.ChatModels, out.DefaultModels))
	return out, nil
}
