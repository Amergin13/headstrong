# Swap audit

Generated 2026-12-09 by `npm run audit:swaps`. Every library exercise (304) at the gym, at home (dumbbells, bench, pullup_bar, bands) and with bodyweight only: 912 swaps.

Each swap is the app's recommended replacement, with the starting load the app would prescribe for a demo athlete (82 kg, intermediate, with demo training history). It is checked against the same rules the app uses:

- **Blocking:** trains a different muscle; needs kit not available there; raises the spinal-load index by more than 0.30; starts heavier than today's estimate without the athlete's own history; a timed exercise without a hold time (or the reverse).
- **Warnings (a person should check):** the original muscle is only secondary; compound ↔ isolation; spinal load up by more than 0.15; also loads another joint; starts below 40% of today's estimate; reps outside the new exercise's range.
- Without the athlete's own history, a swap's starting estimate is capped at 95% of today's planned set and rounded down to real plates.

## Summary

| Check | Blocking | Warnings |
|---|---|---|
| adds_joint | 0 | 107 |
| different_muscle | 6 | 12 |
| load_too_low | 0 | 1 |
| more_spinal_load | 0 | 3 |
| muscle_secondary_only | 0 | 18 |
| role_change | 0 | 34 |

Plan swaps (exercises in the built-in 6-week plans): **105**, with **0** blocking issues. Whole library: **6** blocking.

Exercise joints are inferred from names and movement patterns for all exercises; none is reviewed yet.

## Priority swaps (built-in plans, high risk first)

| Risk | Uses | Where | Exercise | Today | Swap to | Starts at | Calibration | Issues |
|---|---|---|---|---|---|---|---|---|
| high | 21 | gym | Barbell Back Squat | 117.5 kg × 9 | Leg Press | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| high | 21 | home | Barbell Back Squat | 117.5 kg × 9 | Dumbbell Bulgarian Split Squat | 18 kg × 8 | ANCHOR_PRIOR | none |
| high | 21 | travel | Barbell Back Squat | 117.5 kg × 9 | Slow-Tempo Bulgarian Split Squat | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| high | 15 | gym | Barbell Bench Press | 92.5 kg × 11 | Flat Dumbbell Bench Press | 36 kg × 8 | ANCHOR_PRIOR | none |
| high | 15 | home | Barbell Bench Press | 92.5 kg × 11 | Flat Dumbbell Bench Press | 36 kg × 8 | ANCHOR_PRIOR | none |
| high | 15 | travel | Barbell Bench Press | 92.5 kg × 11 | Feet-Elevated Deficit Push-Up | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| high | 15 | gym | Leg Press | 117.5 kg × 10 | Barbell Reverse Lunge | bodyweight or first-set calibration × 8 | EFFORT_ONLY | none |
| high | 15 | home | Leg Press | 117.5 kg × 10 | Deficit Dumbbell Reverse Lunge | bodyweight or first-set calibration × 8 | EFFORT_ONLY | none |
| high | 15 | travel | Leg Press | 117.5 kg × 10 | Slow-Tempo Bulgarian Split Squat | bodyweight or first-set calibration × 12 | EFFORT_ONLY | adds_joint (also loads Lumbar Spine) |
| high | 15 | gym | Romanian Deadlift (RDL) | 127.5 kg × 11 | Dumbbell Romanian Deadlift | 44 kg × 8 | ANCHOR_PRIOR | none |
| high | 15 | home | Romanian Deadlift (RDL) | 127.5 kg × 11 | Dumbbell Romanian Deadlift | 44 kg × 8 | ANCHOR_PRIOR | none |
| high | 15 | travel | Romanian Deadlift (RDL) | 127.5 kg × 11 | Single-Leg Romanian Deadlift | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| high | 9 | gym | Guillotine press | 85 kg × 10 | Incline Dumbbell Press | 39 kg × 10 | OWN_HISTORY | none |
| high | 9 | home | Guillotine press | 85 kg × 10 | Incline Dumbbell Press | 39 kg × 10 | OWN_HISTORY | none |
| high | 9 | travel | Guillotine press | 85 kg × 10 | Standard Floor Push-Up | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| high | 9 | gym | Reverse-grip bent-over row | 85 kg × 10 | Double Kettlebell Gorilla Row | 30 kg × 8 | ANCHOR_PRIOR | none |
| high | 9 | home | Reverse-grip bent-over row | 85 kg × 10 | Chest-Supported Dumbbell Row | 32 kg × 8 | ANCHOR_PRIOR | none |
| high | 9 | travel | Reverse-grip bent-over row | 85 kg × 10 | Bar / Table Inverted Row | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| high | 9 | gym | Seated barbell behind-the-neck press | 60 kg × 10 | Arnold Dumbbell Press | 22 kg × 8 | ANCHOR_PRIOR | none |
| high | 9 | home | Seated barbell behind-the-neck press | 60 kg × 10 | Seated DB Shoulder Press | 22 kg × 8 | ANCHOR_PRIOR | none |
| high | 9 | travel | Seated barbell behind-the-neck press | 60 kg × 10 | Pike Handstand Walkout | bodyweight or first-set calibration × 18 | ANCHOR_PRIOR | none |
| high | 6 | gym | Dumbbell Bulgarian Split Squat | 25 kg × 8 | Barbell Back Squat | 117.5 kg × 8 | OWN_HISTORY | none |
| high | 6 | home | Dumbbell Bulgarian Split Squat | 25 kg × 8 | Deficit Dumbbell Reverse Lunge | 20 kg × 8 | ANCHOR_PRIOR | none |
| high | 6 | travel | Dumbbell Bulgarian Split Squat | 25 kg × 8 | Slow-Tempo Bulgarian Split Squat | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| high | 6 | gym | Dumbbell Romanian Deadlift | 54 kg × 8 | Romanian Deadlift (RDL) | 127.5 kg × 10 | OWN_HISTORY | none |
| high | 6 | home | Dumbbell Romanian Deadlift | 54 kg × 8 | Kickstand Dumbbell Romanian Deadlift | 36 kg × 8 | ANCHOR_PRIOR | none |
| high | 6 | travel | Dumbbell Romanian Deadlift | 54 kg × 8 | Bodyweight Good Morning / Hip Hinge | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| normal | 21 | gym | Seated Leg Curl | 55 kg × 13 | Unilateral Seated / Standing Single-Leg Curl | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 21 | home | Seated Leg Curl | 55 kg × 13 | Dumbbell Lying Leg Curl | 42 kg × 10 | ANCHOR_PRIOR | none |
| normal | 21 | travel | Seated Leg Curl | 55 kg × 13 | Negative Nordic Hamstring Curl | bodyweight or first-set calibration × 13 | ANCHOR_PRIOR | none |
| normal | 15 | gym | Cable Face Pull | 25 kg × 16 | Chest-Supported Dumbbell Rear-Delt Row | 10 kg × 10 | ANCHOR_PRIOR | adds_joint (also loads Elbow Tendons) |
| normal | 15 | home | Cable Face Pull | 25 kg × 16 | Chest-Supported Rear Delt DB Fly | 8 kg × 12 | ANCHOR_PRIOR | adds_joint (also loads Elbow Tendons) |
| normal | 15 | travel | Cable Face Pull | 25 kg × 16 | Prone Floor Rear-Delt W-Raise | bodyweight or first-set calibration × 15 | ANCHOR_PRIOR | adds_joint (also loads Elbow Tendons) |
| normal | 15 | gym | Cable Tricep Pushdown | 30 kg × 13 | Single-Arm Cable Triceps Pushdown | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 15 | home | Cable Tricep Pushdown | 30 kg × 13 | Overhead Dumbbell Tricep Extension | 22 kg × 10 | ANCHOR_PRIOR | none |
| normal | 15 | travel | Cable Tricep Pushdown | 30 kg × 13 | Diamond Push-Up / Bench Dip | bodyweight or first-set calibration × 10 | ANCHOR_PRIOR | none |
| normal | 15 | gym | DB Lateral Raise | 8 kg × 16 | Cable Lateral Raise | 10 kg × 15 | OWN_HISTORY | none |
| normal | 15 | home | DB Lateral Raise | 8 kg × 16 | Seated lateral raise | 7 kg × 12 | ANCHOR_PRIOR | none |
| normal | 15 | travel | DB Lateral Raise | 8 kg × 16 | Side-Plank Shoulder Abduction Raise | bodyweight or first-set calibration × 12 | ANCHOR_PRIOR | adds_joint (also loads Elbow Tendons) |
| normal | 15 | gym | Dumbbell Incline Curl | 12 kg × 13 | EZ-Bar Bicep Curl | 30 kg × 8 | ANCHOR_PRIOR | none |
| normal | 15 | home | Dumbbell Incline Curl | 12 kg × 13 | Incline dumbbell biceps curl | 11 kg × 10 | ANCHOR_PRIOR | none |
| normal | 15 | travel | Dumbbell Incline Curl | 12 kg × 13 | Doorframe Isometric Bicep Curl / Towel Pull | bodyweight or first-set calibration × 12 | ANCHOR_PRIOR | none |
| normal | 15 | gym | Incline Dumbbell Press | 39 kg × 11 | Incline Barbell Bench Press | 95 kg × 6 | ANCHOR_PRIOR | none |
| normal | 15 | home | Incline Dumbbell Press | 39 kg × 11 | Flat Dumbbell Bench Press | 40 kg × 8 | ANCHOR_PRIOR | none |
| normal | 15 | travel | Incline Dumbbell Press | 39 kg × 11 | Feet-Elevated Deficit Push-Up | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| normal | 15 | gym | Lat Pulldown | bodyweight or first-set calibration × 8 | Plate-Loaded Iso-Lateral Pulldown | bodyweight or first-set calibration × 8 | EFFORT_ONLY | none |
| normal | 15 | home | Lat Pulldown | bodyweight or first-set calibration × 8 | Bench Dumbbell Lat Pullover | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 15 | travel | Lat Pulldown | bodyweight or first-set calibration × 8 | Doorframe Overhead Lat Pull / Towel Pull | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 15 | gym | Seated Cable Row | 70 kg × 13 | Chest-Supported Dumbbell Row | 26 kg × 8 | ANCHOR_PRIOR | none |
| normal | 15 | home | Seated Cable Row | 70 kg × 13 | Chest-Supported Dumbbell Row | 26 kg × 8 | ANCHOR_PRIOR | none |
| normal | 15 | travel | Seated Cable Row | 70 kg × 13 | Bar / Table Inverted Row | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| normal | 15 | gym | Seated Calf Raise | 45 kg × 16 | Standing Calf Raise | 85 kg × 15 | OWN_HISTORY | none |
| normal | 15 | home | Seated Calf Raise | 45 kg × 16 | Single-Leg Dumbbell Step Calf Raise | bodyweight or first-set calibration × 10 | ANCHOR_PRIOR | none |
| normal | 15 | travel | Seated Calf Raise | 45 kg × 16 | Slow-Tempo Deficit Single-Leg Calf Raise | bodyweight or first-set calibration × 15 | ANCHOR_PRIOR | none |
| normal | 15 | gym | Seated DB Shoulder Press | 24 kg × 8 | Machine Overhead Shoulder Press | bodyweight or first-set calibration × 8 | EFFORT_ONLY | none |
| normal | 15 | home | Seated DB Shoulder Press | 24 kg × 8 | Arnold Dumbbell Press | 20 kg × 8 | ANCHOR_PRIOR | none |
| normal | 15 | travel | Seated DB Shoulder Press | 24 kg × 8 | Pike Handstand Walkout | bodyweight or first-set calibration × 16 | ANCHOR_PRIOR | none |
| normal | 15 | gym | Standing Calf Raise | 85 kg × 15 | Single-Leg Dumbbell Step Calf Raise | 9 kg × 10 | ANCHOR_PRIOR | none |
| normal | 15 | home | Standing Calf Raise | 85 kg × 15 | Single-Leg Dumbbell Step Calf Raise | 9 kg × 10 | ANCHOR_PRIOR | none |
| normal | 15 | travel | Standing Calf Raise | 85 kg × 15 | Slow-Tempo Deficit Single-Leg Calf Raise | bodyweight or first-set calibration × 15 | ANCHOR_PRIOR | none |
| normal | 15 | gym | Weighted gym ball crunch | 13 kg × 12 | Cable High-to-Low Woodchopper | bodyweight or first-set calibration × 10 | EFFORT_ONLY | adds_joint (also loads Shoulder Capsule, Elbow Tendons) |
| normal | 15 | home | Weighted gym ball crunch | 13 kg × 12 | Captain's Chair Knee / Leg Raise | bodyweight or first-set calibration × 10 | ANCHOR_PRIOR | adds_joint (also loads Shoulder Capsule, Elbow Tendons) |
| normal | 15 | travel | Weighted gym ball crunch | 13 kg × 12 | Dead Bug / Cross-Body Hollow Reach | bodyweight or first-set calibration × 15 | ANCHOR_PRIOR | adds_joint (also loads Shoulder Capsule, Elbow Tendons) |
| normal | 9 | gym | Dumbbell hammer preacher curl | 15 kg × 10 | EZ-Bar Preacher Curl | 35 kg × 8 | ANCHOR_PRIOR | none |
| normal | 9 | home | Dumbbell hammer preacher curl | 15 kg × 10 | Incline dumbbell biceps curl | 14 kg × 10 | ANCHOR_PRIOR | none |
| normal | 9 | travel | Dumbbell hammer preacher curl | 15 kg × 10 | Underhand Chin-Up / Towel Bicep Curl | bodyweight or first-set calibration × 10 | ANCHOR_PRIOR | none |
| normal | 9 | gym | Dumbbell upright row | 21 kg × 12 | Cable Lateral Raise | 10 kg × 15 | OWN_HISTORY | role_change (compound → isolation) |
| normal | 9 | home | Dumbbell upright row | 21 kg × 12 | DB Lateral Raise | 8 kg × 15 | OWN_HISTORY | role_change (compound → isolation) |
| normal | 9 | travel | Dumbbell upright row | 21 kg × 12 | Prone Floor Lateral Y-T Raise | bodyweight or first-set calibration × 15 | ANCHOR_PRIOR | role_change (compound → isolation) |
| normal | 9 | gym | Hammer-grip chin-up | bodyweight or first-set calibration × 8 | Weighted Pull-Up | 17.5 kg × 8 | OWN_HISTORY | none |
| normal | 9 | home | Hammer-grip chin-up | bodyweight or first-set calibration × 8 | Weighted Pull-Up | 17.5 kg × 8 | OWN_HISTORY | none |
| normal | 9 | travel | Hammer-grip chin-up | bodyweight or first-set calibration × 8 | Doorframe Overhead Lat Pull / Towel Pull | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 9 | gym | Incline dumbbell biceps curl | 15 kg × 10 | EZ-Bar Preacher Curl | 35 kg × 8 | ANCHOR_PRIOR | none |
| normal | 9 | home | Incline dumbbell biceps curl | 15 kg × 10 | Incline Prone Spider Dumbbell Curl | 14 kg × 10 | ANCHOR_PRIOR | none |
| normal | 9 | travel | Incline dumbbell biceps curl | 15 kg × 10 | Underhand Chin-Up / Towel Bicep Curl | bodyweight or first-set calibration × 10 | ANCHOR_PRIOR | none |
| normal | 9 | gym | Kneeling overhead cable triceps extension | 35 kg × 12 | Overhead Dumbbell Tricep Extension | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 9 | home | Kneeling overhead cable triceps extension | 35 kg × 12 | Overhead Dumbbell Tricep Extension | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 9 | travel | Kneeling overhead cable triceps extension | 35 kg × 12 | Diamond Push-Up / Bench Dip | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 9 | gym | Ring press-up | bodyweight or first-set calibration × 10 | Dumbbell Floor Press | bodyweight or first-set calibration × 8 | EFFORT_ONLY | none |
| normal | 9 | home | Ring press-up | bodyweight or first-set calibration × 10 | Dumbbell Floor Press | bodyweight or first-set calibration × 8 | EFFORT_ONLY | none |
| normal | 9 | travel | Ring press-up | bodyweight or first-set calibration × 10 | Standard Floor Push-Up | bodyweight or first-set calibration × 12 | EFFORT_ONLY | none |
| normal | 9 | gym | Seated lateral raise | 13 kg × 12 | DB Lateral Raise | 8 kg × 15 | OWN_HISTORY | none |
| normal | 9 | home | Seated lateral raise | 13 kg × 12 | DB Lateral Raise | 8 kg × 15 | OWN_HISTORY | none |
| normal | 9 | travel | Seated lateral raise | 13 kg × 12 | Prone Floor Lateral Y-T Raise | bodyweight or first-set calibration × 15 | ANCHOR_PRIOR | adds_joint (also loads Elbow Tendons) |
| normal | 9 | gym | Triceps dip | bodyweight or first-set calibration × 10 | Seated Machine Dip / Triceps Press | bodyweight or first-set calibration × 8 | EFFORT_ONLY | none |
| normal | 9 | home | Triceps dip | bodyweight or first-set calibration × 10 | Dumbbell Tate Press | bodyweight or first-set calibration × 10 | EFFORT_ONLY | role_change (compound → isolation) |
| normal | 9 | travel | Triceps dip | bodyweight or first-set calibration × 10 | Diamond Push-Up / Bench Dip | bodyweight or first-set calibration × 10 | EFFORT_ONLY | role_change (compound → isolation) |
| normal | 6 | gym | Cable Kneeling Crunch | 35 kg × 12 | Seated Machine Ab Crunch | bodyweight or first-set calibration × 10 | EFFORT_ONLY | none |
| normal | 6 | home | Cable Kneeling Crunch | 35 kg × 12 | Weighted gym ball crunch | bodyweight or first-set calibration × 12 | EFFORT_ONLY | adds_joint (also loads Knee / Patellar) |
| normal | 6 | travel | Cable Kneeling Crunch | 35 kg × 12 | Dead Bug / Cross-Body Hollow Reach | bodyweight or first-set calibration × 15 | EFFORT_ONLY | none |
| normal | 6 | gym | Cable Lateral Raise | 10 kg × 16 | Behind-the-Back Cable Lateral Raise | bodyweight or first-set calibration × 12 | EFFORT_ONLY | none |
| normal | 6 | home | Cable Lateral Raise | 10 kg × 16 | Single-Arm Side-Lying Incline Lateral Raise | 4 kg × 12 | ANCHOR_PRIOR | none |
| normal | 6 | travel | Cable Lateral Raise | 10 kg × 16 | Side-Plank Shoulder Abduction Raise | bodyweight or first-set calibration × 12 | ANCHOR_PRIOR | adds_joint (also loads Elbow Tendons) |
| normal | 6 | gym | Chest-Supported Dumbbell Row | 32 kg × 8 | Seated Cable Row | 70 kg × 12 | OWN_HISTORY | none |
| normal | 6 | home | Chest-Supported Dumbbell Row | 32 kg × 8 | Helms Prone Incline Dumbbell Row | 28 kg × 8 | ANCHOR_PRIOR | none |
| normal | 6 | travel | Chest-Supported Dumbbell Row | 32 kg × 8 | Bar / Table Inverted Row | bodyweight or first-set calibration × 20 | ANCHOR_PRIOR | none |
| normal | 6 | gym | Decline gym ball plank | bodyweight or first-set calibration × 1 | Cable High-to-Low Woodchopper | bodyweight or first-set calibration × 10 | EFFORT_ONLY | adds_joint (also loads Elbow Tendons) |
| normal | 6 | home | Decline gym ball plank | bodyweight or first-set calibration × 1 | Weighted gym ball crunch | bodyweight or first-set calibration × 12 | EFFORT_ONLY | adds_joint (also loads Knee / Patellar) |
| normal | 6 | travel | Decline gym ball plank | bodyweight or first-set calibration × 1 | Side Plank Hold | 45s hold |  | none |
| normal | 6 | gym | High-intensity interval sprints | bodyweight or first-set calibration × 1 | Assault / Echo AirBike Intervals | 30s hold |  | none |
| normal | 6 | home | High-intensity interval sprints | bodyweight or first-set calibration × 1 | Hardstyle RKC Plank Hold | 30s hold |  | muscle_secondary_only (Quads is only a secondary muscle of Hardstyle RKC Plank Hold); role_change (compound → isolation); adds_joint (also loads Shoulder Capsule, Elbow Tendons) |
| normal | 6 | travel | High-intensity interval sprints | bodyweight or first-set calibration × 1 | Hardstyle RKC Plank Hold | 30s hold |  | muscle_secondary_only (Quads is only a secondary muscle of Hardstyle RKC Plank Hold); role_change (compound → isolation); adds_joint (also loads Shoulder Capsule, Elbow Tendons) |
| normal | 6 | gym | Seated Cable Chest Press | 100 kg × 10 | Barbell Bench Press | 92.5 kg × 10 | OWN_HISTORY | none |
| normal | 6 | home | Seated Cable Chest Press | 100 kg × 10 | Incline Dumbbell Press | 39 kg × 10 | OWN_HISTORY | none |
| normal | 6 | travel | Seated Cable Chest Press | 100 kg × 10 | Standard Floor Push-Up | bodyweight or first-set calibration × 12 | EFFORT_ONLY | none |

## Every blocking issue

| Where | Exercise | Swap to | Issue |
|---|---|---|---|
| gym | Couch Hip-Flexor & Quad Mobilization | Kettlebell Halo | different_muscle (Kettlebell Halo trains Shoulders, not Quads) |
| home | Couch Hip-Flexor & Quad Mobilization | Single-Arm Side-Lying Dumbbell External Rotation | different_muscle (Single-Arm Side-Lying Dumbbell External Rotation trains Rear Delts, not Quads) |
| travel | Couch Hip-Flexor & Quad Mobilization | Knee-to-Wall Ankle Dorsiflexion Mobilization | different_muscle (Knee-to-Wall Ankle Dorsiflexion Mobilization trains Calves, not Quads) |
| gym | Knee-to-Wall Ankle Dorsiflexion Mobilization | Kettlebell Halo | different_muscle (Kettlebell Halo trains Shoulders, not Calves) |
| home | Knee-to-Wall Ankle Dorsiflexion Mobilization | Single-Arm Side-Lying Dumbbell External Rotation | different_muscle (Single-Arm Side-Lying Dumbbell External Rotation trains Rear Delts, not Calves) |
| travel | Knee-to-Wall Ankle Dorsiflexion Mobilization | Couch Hip-Flexor & Quad Mobilization | different_muscle (Couch Hip-Flexor & Quad Mobilization trains Quads, not Calves) |

## How to review

Open `swap-audit.csv`, filter to your area, and fill in `reviewer_verdict` (ok / change / remove) and `reviewer_note`. Rows with verdicts can then become fixed expectations in suite 85.
