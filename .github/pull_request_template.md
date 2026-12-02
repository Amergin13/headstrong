<!-- Title: [H1-xx] What changed, in plain words. Plan and use cases: docs/RELEASE_PLAN.md -->

**Unit of work:** H1-xx
**Use cases touched:** UC…

## What changed for the athlete

## Checks

- [ ] `npm run qa` passes (type check, engine and API suites, build, local e2e)
- [ ] `npm run audit:swaps`, if swaps, exercise data or load rules changed
- [ ] `npm run qa:screens -- UC…` reviewed for every touched use case: right numbers, right words, nothing clipped or repeated
- [ ] Walked the touched use cases on a phone (`npm run local`), if this finishes a unit
- [ ] Added a scenario to suite 86, if this fixes a coach bug
- [ ] `npm run design-system:sync`, if UI changed
- [ ] Ticked the unit and updated its status in `docs/RELEASE_PLAN.md`
