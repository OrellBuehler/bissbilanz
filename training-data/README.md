# Training data

The exercise catalog, cardio activities, how-to texts and fixed numbers of the workout module, one source for the web, Android and iOS. The apps read `dist/` in place: the web as a lazy chunk, Android as assets, iOS as bundle resources. No code is generated from it.

| Source            | Content                                                                                                                     | In `dist/`                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| `muscles.json`    | 24 muscle groups and 5 parts of one (`parent`)                                                                              | `catalog.json`                |
| `exercises.json`  | names, equipment, movement pattern, muscles and a short how-to per exercise                                                 | `catalog.json`, `texts.json`  |
| `activities.json` | cardio activities with their Apple Health and Health Connect type, MET values and whether a distance makes sense            | `activities.json`             |
| `rules.json`      | rest lengths, weight steps, defaults for a new exercise, borders between easy, moderate and hard                            | `rules.json`                  |
| `word-list.json`  | words the module must not use (it records training, it judges no injury or illness), checked over these files and the texts | not shipped, used by the test |

After a change run `bun run training:generate` and commit `dist/`. CI runs `bun run training:check`.

## Rules

- An id is stored in workouts. It is never renamed or removed, and never looks like a UUID: own exercises of a user have UUIDs. Activities share the id space, because cardio inside a workout is an exercise with the activity's id.
- `muscles`: 1 is a target and counts one set, 0.5 is a helper and counts half a set. `alsoInvolved` is shown by name and counts nothing. A part (`chest-upper`) is never added to its parent and needs it in the list.
- `basis`: `study` if a training trial measured growth for at least one listed muscle (`measured` names them), `anatomy` for reasoning from the movement, `convention` for common practice.
- `perSide`: one set covers both sides and the repetitions or seconds are per side.
- `metByEffort` and `met` (no effort given) come from the 2024 Adult Compendium of Physical Activities; `compendium` names the three codes.
- Both languages are filled, in the spelling without ß.
- The German name is the one German-speaking gyms use, also when it is English (Shrugs, Rack Pull). Other common names, plurals included, go into `aka`: the search finds them, the apps never show them.
