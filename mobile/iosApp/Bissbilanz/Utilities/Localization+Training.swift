import Foundation

// Strings of the training module: workouts, cardio, exercises, its settings and
// the tab question. The same wording as Android's `training_*` strings. Kept in
// its own file to avoid merge conflicts in the shared Localization.swift; same
// `localized` helper, re-declared privately.
extension L10n {
    static var trainingTitle: String {
        localized("training_title", en: "Training", de: "Training")
    }

    static var trainingStart: String {
        localized("training_start", en: "Start workout", de: "Workout starten")
    }

    static var trainingLogCardio: String {
        localized("training_log_cardio", en: "Log cardio", de: "Ausdauer erfassen")
    }

    static var trainingEnterPast: String {
        localized("training_enter_past", en: "Enter a past workout", de: "Workout nachtragen")
    }

    static var trainingExercises: String {
        localized("training_exercises", en: "Exercises", de: "Übungen")
    }

    static var trainingRunning: String {
        localized("training_running", en: "Workout running", de: "Workout läuft")
    }

    static func trainingRunningSince(_ time: String) -> String {
        localized("training_running_since", en: "Since \(time)", de: "Seit \(time)")
    }

    static var trainingRunningEmpty: String {
        localized("training_running_empty", en: "No exercise yet", de: "Noch keine Übung")
    }

    static var trainingContinue: String {
        localized("training_continue", en: "Continue", de: "Weiter")
    }

    static var trainingStillTraining: String {
        localized("training_still_training", en: "Is this workout still running?", de: "Läuft dieses Workout noch?")
    }

    static var trainingServerUnreachable: String {
        localized(
            "training_server_unreachable",
            en: "The server can't be reached right now. The workout stays on this device.",
            de: "Der Server ist gerade nicht erreichbar. Das Workout bleibt auf diesem Gerät."
        )
    }

    static func trainingLastSetAt(_ time: String) -> String {
        localized("training_last_set_at", en: "The last set was at \(time).", de: "Der letzte Satz war um \(time).")
    }

    static var trainingNoSetYet: String {
        localized("training_no_set_yet", en: "No set is done yet.", de: "Noch kein Satz ist erledigt.")
    }

    static func trainingFinishAt(_ time: String) -> String {
        localized("training_finish_at", en: "Finish at \(time)", de: "Um \(time) beenden")
    }

    static var trainingOtherDevice: String {
        localized("training_other_device", en: "Running on another device", de: "Läuft auf einem anderen Gerät")
    }

    static var trainingHistory: String {
        localized("training_history", en: "Workouts", de: "Workouts")
    }

    static var trainingHistoryEmptyTitle: String {
        localized("training_history_empty_title", en: "No workouts yet", de: "Noch keine Workouts")
    }

    static var trainingHistoryEmpty: String {
        localized(
            "training_history_empty",
            en: "Start a workout and log it set by set, or log a run afterwards.",
            de: "Starte ein Workout und erfasse Satz für Satz, oder erfasse einen Lauf nachträglich."
        )
    }

    static var trainingWorkout: String {
        localized("training_workout", en: "Workout", de: "Workout")
    }

    static func trainingMinutes(_ minutes: String) -> String {
        localized("training_minutes", en: "\(minutes) min", de: "\(minutes) Min.")
    }

    static func trainingHoursMinutes(_ hours: Int, _ minutes: Int) -> String {
        localized("training_hours_minutes", en: "\(hours) h \(minutes) min", de: "\(hours) Std. \(minutes) Min.")
    }

    static func trainingReps(_ reps: String) -> String {
        localized("training_reps", en: "\(reps) reps", de: "\(reps) Wdh.")
    }

    static var trainingStartEmpty: String {
        localized("training_start_empty", en: "Empty workout", de: "Leeres Workout")
    }

    static var trainingStartEmptyHint: String {
        localized("training_start_empty_hint", en: "Add exercises as you go", de: "Übungen unterwegs hinzufügen")
    }

    static var trainingStartAgain: String {
        localized("training_start_again", en: "Do one again", de: "Eines wiederholen")
    }

    static func trainingExerciseOf(_ number: Int, _ count: Int) -> String {
        localized("training_exercise_of", en: "Exercise \(number) of \(count)", de: "Übung \(number) von \(count)")
    }

    static func trainingSetOf(_ number: Int, _ count: Int) -> String {
        localized("training_set_of", en: "Set \(number) of \(count)", de: "Satz \(number) von \(count)")
    }

    static func trainingWarmupOf(_ number: Int, _ count: Int) -> String {
        localized("training_warmup_of", en: "Warm-up \(number) of \(count)", de: "Aufwärmsatz \(number) von \(count)")
    }

    static var trainingWarmup: String {
        localized("training_warmup", en: "Warm-up", de: "Aufwärmsatz")
    }

    static var trainingSet: String {
        localized("training_set", en: "Set", de: "Satz")
    }

    static var trainingWeight: String {
        localized("training_weight", en: "Weight", de: "Gewicht")
    }

    static var trainingExtraWeight: String {
        localized("training_extra_weight", en: "Extra weight", de: "Zusatzgewicht")
    }

    static var trainingExtraWeightHint: String {
        localized("training_extra_weight_hint", en: "Minus is assistance", de: "Minus ist Unterstützung")
    }

    static var trainingAddExtraWeight: String {
        localized("training_add_extra_weight", en: "Add extra weight", de: "Zusatzgewicht eingeben")
    }

    static var trainingRepsLabel: String {
        localized("training_reps_label", en: "Reps", de: "Wiederholungen")
    }

    static var trainingRepsPerSide: String {
        localized("training_reps_per_side", en: "Reps per side", de: "Wiederholungen pro Seite")
    }

    static var trainingTime: String {
        localized("training_time", en: "Time", de: "Zeit")
    }

    static var trainingDistance: String {
        localized("training_distance", en: "Distance", de: "Distanz")
    }

    static var trainingSecondsUnit: String {
        localized("training_seconds_unit", en: "s", de: "s")
    }

    static var trainingMinutesUnit: String {
        localized("training_minutes_unit", en: "min", de: "Min.")
    }

    static var trainingLastTime: String {
        localized("training_last_time", en: "Last time", de: "Letztes Mal")
    }

    static var trainingFirstTime: String {
        localized("training_first_time", en: "First time", de: "Zum ersten Mal")
    }

    static var trainingHideKeyboard: String {
        localized("training_hide_keyboard", en: "Hide keyboard", de: "Tastatur ausblenden")
    }

    static var trainingBack: String {
        localized("training_back", en: "Back", de: "Zurück")
    }

    static var trainingNotStored: String {
        localized(
            "training_not_stored",
            en: "This iPhone could not store the last change. Keep the app open and finish the workout here.",
            de: "Dieses iPhone konnte die letzte Änderung nicht speichern. Lass die App offen und beende "
                + "das Workout hier."
        )
    }

    static var trainingDone: String {
        localized("training_done", en: "Done", de: "Fertig")
    }

    static var trainingEnterWeight: String {
        localized("training_enter_weight", en: "Enter a weight first", de: "Gib zuerst ein Gewicht ein")
    }

    static var trainingStartTimer: String {
        localized("training_start_timer", en: "Start", de: "Start")
    }

    static var trainingStartLeft: String {
        localized("training_start_left", en: "Start left side", de: "Linke Seite starten")
    }

    static var trainingStartRight: String {
        localized("training_start_right", en: "Start right side", de: "Rechte Seite starten")
    }

    static var trainingStop: String {
        localized("training_stop", en: "Stop", de: "Stopp")
    }

    static var trainingLeft: String {
        localized("training_left", en: "Left side", de: "Linke Seite")
    }

    static var trainingRight: String {
        localized("training_right", en: "Right side", de: "Rechte Seite")
    }

    static var trainingLogWithoutTimer: String {
        localized("training_log_without_timer", en: "No timer", de: "Ohne Timer")
    }

    static var trainingRest: String {
        localized("training_rest", en: "Rest", de: "Pause")
    }

    static var trainingRestLess: String {
        localized("training_rest_less", en: "15 seconds less rest", de: "15 Sekunden weniger Pause")
    }

    static var trainingRestMore: String {
        localized("training_rest_more", en: "30 seconds more rest", de: "30 Sekunden mehr Pause")
    }

    static var trainingSkipRest: String {
        localized("training_skip_rest", en: "Skip rest", de: "Pause überspringen")
    }

    static var trainingRestOver: String {
        localized("training_rest_over", en: "Rest is over", de: "Pause vorbei")
    }

    static var trainingTimeUp: String {
        localized("training_time_up", en: "Time is up", de: "Zeit ist um")
    }

    static var trainingAlert: String {
        localized("training_alert", en: "End of a rest", de: "Ende einer Pause")
    }

    static var trainingAlertNotifications: String {
        localized(
            "training_alert_notifications",
            en: "Allow notifications to hear that a rest is over while you use another app.",
            de: "Erlaube Benachrichtigungen, damit du das Ende einer Pause auch in anderen Apps erfährst."
        )
    }

    static var trainingAlertAllow: String {
        localized("training_alert_allow", en: "Allow", de: "Erlauben")
    }

    static var trainingRepsLeft: String {
        localized("training_reps_left", en: "Reps left", de: "Noch möglich")
    }

    static var trainingRepsLeftQuestion: String {
        localized(
            "training_reps_left_question",
            en: "How many more reps were possible?",
            de: "Wie viele Wiederholungen wären noch gegangen?"
        )
    }

    static var trainingRepsLeftFive: String {
        localized("training_reps_left_five", en: "5 or more", de: "5 oder mehr")
    }

    static var trainingRpe: String {
        localized("training_rpe", en: "RPE", de: "RPE")
    }

    static var trainingRpeQuestion: String {
        localized("training_rpe_question", en: "How hard was it, up to 10?", de: "Wie anstrengend war es, bis 10?")
    }

    static var trainingSets: String {
        localized("training_sets", en: "Sets", de: "Sätze")
    }

    static var trainingAddSet: String {
        localized("training_add_set", en: "Add set", de: "Satz hinzufügen")
    }

    static var trainingAddWarmup: String {
        localized("training_add_warmup", en: "Add warm-up", de: "Aufwärmsatz hinzufügen")
    }

    static var trainingRemoveSet: String {
        localized("training_remove_set", en: "Remove set", de: "Satz entfernen")
    }

    static var trainingSkipSet: String {
        localized("training_skip_set", en: "Skip set", de: "Satz überspringen")
    }

    static var trainingSkipExercise: String {
        localized("training_skip_exercise", en: "Skip exercise", de: "Übung überspringen")
    }

    static var trainingNotDone: String {
        localized("training_not_done", en: "Not done", de: "Nicht erledigt")
    }

    static var trainingStatusDone: String {
        localized("training_status_done", en: "done", de: "erledigt")
    }

    static var trainingStatusSkipped: String {
        localized("training_status_skipped", en: "skipped", de: "übersprungen")
    }

    static var trainingStatusOpen: String {
        localized("training_status_open", en: "open", de: "offen")
    }

    static var trainingNext: String {
        localized("training_next", en: "Next", de: "Danach")
    }

    static var trainingAllExercises: String {
        localized("training_all_exercises", en: "All exercises", de: "Alle Übungen")
    }

    static var trainingAddExercise: String {
        localized("training_add_exercise", en: "Add exercise", de: "Übung hinzufügen")
    }

    static var trainingAddFirst: String {
        localized("training_add_first", en: "Add your first exercise to begin.", de: "Füge deine erste Übung hinzu.")
    }

    static var trainingSwap: String {
        localized("training_swap", en: "Swap exercise", de: "Übung tauschen")
    }

    static var trainingRemoveExercise: String {
        localized("training_remove_exercise", en: "Remove exercise", de: "Übung entfernen")
    }

    static func trainingRemoveExerciseTitle(_ name: String) -> String {
        localized("training_remove_exercise_title", en: "Remove \(name)?", de: "\(name) entfernen?")
    }

    static var trainingRemoveExerciseDescription: String {
        localized(
            "training_remove_exercise_description",
            en: "Its sets are deleted from this workout.",
            de: "Die Sätze dieser Übung werden aus dem Workout gelöscht."
        )
    }

    static var trainingSupersetWithNext: String {
        localized("training_superset_with_next", en: "Superset with the next one", de: "Supersatz mit der nächsten")
    }

    static var trainingLeaveSuperset: String {
        localized("training_leave_superset", en: "Leave the superset", de: "Supersatz auflösen")
    }

    static var trainingSuperset: String {
        localized("training_superset", en: "Superset", de: "Supersatz")
    }

    static var trainingRestBetween: String {
        localized("training_rest_between", en: "Rest between sets", de: "Pause zwischen den Sätzen")
    }

    static var trainingNoRest: String {
        localized("training_no_rest", en: "None", de: "Keine")
    }

    static var trainingNote: String {
        localized("training_note", en: "Note", de: "Notiz")
    }

    static var trainingNotePlaceholder: String {
        localized("training_note_placeholder", en: "Seat height, grip …", de: "Sitzhöhe, Griff …")
    }

    static var trainingDiscard: String {
        localized("training_discard", en: "Discard workout", de: "Workout verwerfen")
    }

    static var trainingSignOutTitle: String {
        localized("training_sign_out_title", en: "A workout is still running", de: "Ein Workout läuft noch")
    }

    static var trainingSignOutMessage: String {
        localized(
            "training_sign_out_message",
            en: "Its last sets have not been uploaded yet. Signing out removes them from this device.",
            de: "Seine letzten Sätze wurden noch nicht hochgeladen. Beim Abmelden werden sie von diesem Gerät entfernt."
        )
    }

    static var trainingSignOutAnyway: String {
        localized("training_sign_out_anyway", en: "Sign out anyway", de: "Trotzdem abmelden")
    }

    static var trainingDiscardTitle: String {
        localized("training_discard_title", en: "Discard this workout?", de: "Dieses Workout verwerfen?")
    }

    static var trainingDiscardDescription: String {
        localized(
            "training_discard_description",
            en: "All sets of it are deleted.",
            de: "Alle Sätze davon werden gelöscht."
        )
    }

    static var trainingKeep: String {
        localized("training_keep", en: "Keep", de: "Behalten")
    }

    static var trainingSummary: String {
        localized("training_summary", en: "Summary", de: "Zusammenfassung")
    }

    static var trainingAllDone: String {
        localized("training_all_done", en: "All sets done", de: "Alle Sätze erledigt")
    }

    static var trainingFinish: String {
        localized("training_finish", en: "Finish workout", de: "Workout beenden")
    }

    static var trainingNothingDone: String {
        localized(
            "training_nothing_done",
            en: "No set is done, so there is nothing to save.",
            de: "Kein Satz ist erledigt, es gibt nichts zu speichern."
        )
    }

    static var trainingNotes: String {
        localized("training_notes", en: "Notes", de: "Notizen")
    }

    static var trainingSearch: String {
        localized("training_search", en: "Search exercises", de: "Übungen suchen")
    }

    static var trainingSearchEmpty: String {
        localized("training_search_empty", en: "No exercise matches.", de: "Keine Übung passt.")
    }

    static var trainingFilterEquipment: String {
        localized("training_filter_equipment", en: "Equipment", de: "Gerät")
    }

    static var trainingFilterMuscle: String {
        localized("training_filter_muscle", en: "Muscle", de: "Muskel")
    }

    static var trainingFilterAll: String {
        localized("training_filter_all", en: "All", de: "Alle")
    }

    static var trainingTabStrength: String {
        localized("training_tab_strength", en: "Strength", de: "Kraft")
    }

    static var trainingTabCardio: String {
        localized("training_tab_cardio", en: "Cardio", de: "Ausdauer")
    }

    static var trainingOwn: String {
        localized("training_own", en: "Own exercise", de: "Eigene Übung")
    }

    static var trainingOwnExercises: String {
        localized("training_own_exercises", en: "Own exercises", de: "Eigene Übungen")
    }

    static var trainingRecent: String {
        localized("training_recent", en: "Recently used", de: "Zuletzt verwendet")
    }

    static var trainingCatalog: String {
        localized("training_catalog", en: "All exercises", de: "Alle Übungen")
    }

    static var trainingNewExercise: String {
        localized("training_new_exercise", en: "New exercise", de: "Neue Übung")
    }

    static var trainingEditExercise: String {
        localized("training_edit_exercise", en: "Edit exercise", de: "Übung bearbeiten")
    }

    static var trainingArchive: String {
        localized("training_archive", en: "Remove from the list", de: "Aus der Liste entfernen")
    }

    static var trainingArchiveHint: String {
        localized(
            "training_archive_hint",
            en: "Workouts you logged with it stay as they are.",
            de: "Workouts, die du damit erfasst hast, bleiben wie sie sind."
        )
    }

    static var trainingRestore: String {
        localized("training_restore", en: "Put back on the list", de: "Wieder in die Liste aufnehmen")
    }

    static var trainingName: String {
        localized("training_name", en: "Name", de: "Name")
    }

    static var trainingNameMissing: String {
        localized("training_name_missing", en: "Give the exercise a name.", de: "Gib der Übung einen Namen.")
    }

    static var trainingMeasuredIn: String {
        localized("training_measured_in", en: "Counted in", de: "Gezählt in")
    }

    static var trainingModeReps: String {
        localized("training_mode_reps", en: "Repetitions", de: "Wiederholungen")
    }

    static var trainingModeSeconds: String {
        localized("training_mode_seconds", en: "Seconds", de: "Sekunden")
    }

    static var trainingPerSide: String {
        localized("training_per_side", en: "One side at a time", de: "Eine Seite nach der anderen")
    }

    static var trainingWeightStep: String {
        localized("training_weight_step", en: "Weight step", de: "Gewichtsschritt")
    }

    static var trainingMuscles: String {
        localized("training_muscles", en: "Muscles", de: "Muskeln")
    }

    static var trainingMusclesHint: String {
        localized(
            "training_muscles_hint",
            en: "Tap once for a main muscle, twice for a helper.",
            de: "Einmal tippen für einen Hauptmuskel, zweimal für einen Helfer."
        )
    }

    static var trainingMain: String {
        localized("training_main", en: "main", de: "Haupt")
    }

    static var trainingHelper: String {
        localized("training_helper", en: "helper", de: "Helfer")
    }

    static var trainingMainMuscles: String {
        localized("training_main_muscles", en: "Main muscles", de: "Hauptmuskeln")
    }

    static var trainingHelperMuscles: String {
        localized("training_helper_muscles", en: "Helping muscles", de: "Helfende Muskeln")
    }

    static var trainingAlsoInvolved: String {
        localized("training_also_involved", en: "Also at work", de: "Auch beteiligt")
    }

    static var trainingHowTo: String {
        localized("training_how_to", en: "How to do it", de: "So geht es")
    }

    static var trainingBasisStudy: String {
        localized(
            "training_basis_study",
            en: "Muscles from measurements in studies",
            de: "Muskeln aus Messungen in Studien"
        )
    }

    static var trainingBasisAnatomy: String {
        localized(
            "training_basis_anatomy",
            en: "Muscles from anatomy, not measured",
            de: "Muskeln aus der Anatomie, nicht gemessen"
        )
    }

    static var trainingBasisConvention: String {
        localized(
            "training_basis_convention",
            en: "Muscles as commonly described",
            de: "Muskeln wie allgemein beschrieben"
        )
    }

    static var trainingPastSets: String {
        localized("training_past_sets", en: "Your last workouts", de: "Deine letzten Workouts")
    }

    static var trainingNeverDone: String {
        localized("training_never_done", en: "Not logged yet", de: "Noch nicht erfasst")
    }

    static var trainingEquipmentBarbell: String {
        localized("training_equipment_barbell", en: "Barbell", de: "Langhantel")
    }

    static var trainingEquipmentDumbbell: String {
        localized("training_equipment_dumbbell", en: "Dumbbell", de: "Kurzhantel")
    }

    static var trainingEquipmentKettlebell: String {
        localized("training_equipment_kettlebell", en: "Kettlebell", de: "Kettlebell")
    }

    static var trainingEquipmentMachine: String {
        localized("training_equipment_machine", en: "Machine", de: "Maschine")
    }

    static var trainingEquipmentCable: String {
        localized("training_equipment_cable", en: "Cable", de: "Kabelzug")
    }

    static var trainingEquipmentBand: String {
        localized("training_equipment_band", en: "Band", de: "Band")
    }

    static var trainingEquipmentBodyweight: String {
        localized("training_equipment_bodyweight", en: "Bodyweight", de: "Körpergewicht")
    }

    static var trainingEquipmentOther: String {
        localized("training_equipment_other", en: "Other", de: "Anderes")
    }

    static var trainingCardioEdit: String {
        localized("training_cardio_edit", en: "Edit cardio", de: "Ausdauer bearbeiten")
    }

    static var trainingActivity: String {
        localized("training_activity", en: "Activity", de: "Aktivität")
    }

    static var trainingDate: String {
        localized("training_date", en: "Date", de: "Datum")
    }

    static var trainingStartedAt: String {
        localized("training_started_at", en: "Started at", de: "Beginn")
    }

    static var trainingEffort: String {
        localized("training_effort", en: "Effort", de: "Anstrengung")
    }

    static var trainingEasy: String {
        localized("training_easy", en: "Easy", de: "Leicht")
    }

    static var trainingModerate: String {
        localized("training_moderate", en: "Moderate", de: "Mittel")
    }

    static var trainingHard: String {
        localized("training_hard", en: "Hard", de: "Hart")
    }

    static var trainingEasyHint: String {
        localized("training_easy_hint", en: "You could chat", de: "Du konntest plaudern")
    }

    static var trainingModerateHint: String {
        localized("training_moderate_hint", en: "Full sentences were possible", de: "Ganze Sätze waren möglich")
    }

    static var trainingHardHint: String {
        localized("training_hard_hint", en: "Only a few words at a time", de: "Nur wenige Wörter am Stück")
    }

    static var trainingEffortHint: String {
        localized(
            "training_effort_hint",
            en: "Without an answer it is estimated from the activity.",
            de: "Ohne Angabe wird sie aus der Aktivität geschätzt."
        )
    }

    static var trainingLog: String {
        localized("training_log", en: "Log", de: "Erfassen")
    }

    static var trainingSave: String {
        localized("training_save", en: "Save", de: "Speichern")
    }

    static var trainingMinutesMissing: String {
        localized("training_minutes_missing", en: "Enter the minutes.", de: "Gib die Minuten ein.")
    }

    static func trainingAboutKcal(_ kcal: String) -> String {
        localized(
            "training_about_kcal",
            en: "About \(kcal) kcal above resting",
            de: "Etwa \(kcal) kcal über dem Ruheumsatz"
        )
    }

    static var trainingNoBodyWeight: String {
        localized(
            "training_no_body_weight",
            en: "Log your body weight to see an estimate of the calories.",
            de: "Erfasse dein Körpergewicht, um eine Schätzung der Kalorien zu sehen."
        )
    }

    static var trainingKcal: String {
        localized("training_kcal", en: "Calories above resting", de: "Kalorien über dem Ruheumsatz")
    }

    static var trainingEstimated: String {
        localized("training_estimated", en: "estimated", de: "geschätzt")
    }

    static var trainingCardioMinutes: String {
        localized("training_cardio_minutes", en: "Cardio minutes", de: "Ausdauerminuten")
    }

    static var trainingFromRating: String {
        localized("training_from_rating", en: "from your rating", de: "aus deiner Angabe")
    }

    static var trainingFromType: String {
        localized("training_from_type", en: "estimated from the activity", de: "aus der Aktivität geschätzt")
    }

    static var trainingFromHeart: String {
        localized("training_from_heart", en: "from heart rate", de: "aus der Herzfrequenz")
    }

    static var trainingRepeat: String {
        localized("training_repeat", en: "Do it again", de: "Nochmals machen")
    }

    static var trainingEdit: String {
        localized("training_edit", en: "Edit", de: "Bearbeiten")
    }

    static var trainingDelete: String {
        localized("training_delete", en: "Delete workout", de: "Workout löschen")
    }

    static var trainingDeleteDescription: String {
        localized(
            "training_delete_description",
            en: "It is deleted on all your devices.",
            de: "Es wird auf allen deinen Geräten gelöscht."
        )
    }

    static var trainingNotFound: String {
        localized(
            "training_not_found",
            en: "This workout is not on this device.",
            de: "Dieses Workout ist nicht auf diesem Gerät."
        )
    }

    static var trainingNotFinished: String {
        localized("training_not_finished", en: "Without an end", de: "Ohne Ende")
    }

    static var trainingStartTime: String {
        localized("training_start_time", en: "Start", de: "Beginn")
    }

    static var trainingEndTime: String {
        localized("training_end_time", en: "End", de: "Ende")
    }

    static var trainingInvalidRange: String {
        localized(
            "training_invalid_range",
            en: "The end must be after the start.",
            de: "Das Ende muss nach dem Beginn liegen."
        )
    }

    static var trainingSettings: String {
        localized("training_settings", en: "Training", de: "Training")
    }

    static var trainingSettingsEnable: String {
        localized("training_settings_enable", en: "Log workouts and cardio", de: "Workouts und Ausdauer erfassen")
    }

    static var trainingSettingsEnableDesc: String {
        localized(
            "training_settings_enable_desc",
            en: "Adds the Training screen on all your devices.",
            de: "Fügt auf allen deinen Geräten den Bereich Training hinzu."
        )
    }

    static var trainingSettingsWidget: String {
        localized("training_settings_widget", en: "Training on Today", de: "Training auf Heute")
    }

    static var trainingSettingsWidgetDesc: String {
        localized(
            "training_settings_widget_desc",
            en: "A card with the day's workouts. Move it under Dashboard layout.",
            de: "Eine Karte mit den Workouts des Tages. Verschieben kannst du sie unter Dashboard-Layout."
        )
    }

    static var trainingWidgetDesc: String {
        localized(
            "training_widget_desc",
            en: "The day's workouts, and the one that is running",
            de: "Die Workouts des Tages und das laufende"
        )
    }

    static var trainingWidgetEmpty: String {
        localized("training_widget_empty", en: "No workout logged", de: "Kein Workout erfasst")
    }

    static var trainingWidgetLog: String {
        localized("training_widget_log", en: "Log a workout", de: "Workout erfassen")
    }

    static var trainingSettingsPrompt: String {
        localized("training_settings_prompt", en: "Ask for reps left", de: "Nach möglichen Wiederholungen fragen")
    }

    static var trainingSettingsPromptDesc: String {
        localized(
            "training_settings_prompt_desc",
            en: "How many more reps were possible",
            de: "Wie viele Wiederholungen noch gegangen wären"
        )
    }

    static var trainingPromptLast: String {
        localized("training_prompt_last", en: "After the last set", de: "Nach dem letzten Satz")
    }

    static var trainingPromptEvery: String {
        localized("training_prompt_every", en: "After every set", de: "Nach jedem Satz")
    }

    static var trainingPromptNever: String {
        localized("training_prompt_never", en: "Never", de: "Nie")
    }

    static var trainingSettingsScale: String {
        localized("training_settings_scale", en: "Show effort as", de: "Anstrengung anzeigen als")
    }

    static var trainingScaleLeft: String {
        localized("training_scale_left", en: "Reps left", de: "Noch mögliche Wdh.")
    }

    static var trainingScaleRpe: String {
        localized("training_scale_rpe", en: "RPE", de: "RPE")
    }

    static var trainingTabAdd: String {
        localized("training_tab_add", en: "As another tab", de: "Als weiterer Tab")
    }

    static func trainingTabInstead(_ tab: String) -> String {
        localized("training_tab_instead", en: "Instead of \(tab)", de: "Statt \(tab)")
    }

    static var trainingTabMore: String {
        localized("training_tab_more", en: "Only under More", de: "Nur unter Mehr")
    }

    static var trainingTabQuestion: String {
        localized("training_tab_question", en: "Where should Training be?", de: "Wo soll Training stehen?")
    }

    static var trainingTabQuestionDesc: String {
        localized(
            "training_tab_question_desc",
            en: "You can change this in the settings at any time.",
            de: "Du kannst das jederzeit in den Einstellungen ändern."
        )
    }

    static var trainingRemoved: String {
        localized("training_removed", en: "Removed from the list", de: "Aus der Liste entfernt")
    }

    static func trainingSetCount(_ count: Int) -> String {
        count == 1
            ? localized("training_sets_one", en: "\(count) set", de: "\(count) Satz")
            : localized("training_sets_other", en: "\(count) sets", de: "\(count) Sätze")
    }

    static func trainingExerciseCount(_ count: Int) -> String {
        count == 1
            ? localized("training_exercises_one", en: "\(count) exercise", de: "\(count) Übung")
            : localized("training_exercises_other", en: "\(count) exercises", de: "\(count) Übungen")
    }

    static func trainingOpenSets(_ count: Int) -> String {
        count == 1
            ? localized(
                "training_open_sets_one",
                en: "\(count) set is still open and will not count.",
                de: "\(count) Satz ist noch offen und zählt nicht."
            )
            : localized(
                "training_open_sets_other",
                en: "\(count) sets are still open and will not count.",
                de: "\(count) Sätze sind noch offen und zählen nicht."
            )
    }

    private static func localized(_ key: String, en: String, de: String) -> String {
        switch currentLocale {
        case .en: en
        case .de: de
        }
    }
}
