# Changelog

## 18.0.1.0.0

### Added

- Bar graph view for every report (`project`, `individual`, `task`, `mo`) showing realised, in progress and budget per pivot line.
- Graph drill-down to the next-level report, mirroring the pivot click-through chain (opens the next report's graph, switchable to pivot).
- `last_update_status` field on the report models, used to color the graph x-axis labels (off_track red, at_risk yellow, otherwise green).

### Changed

- Realised and in-progress bars are stacked, budget is shown beside them.
- Bar colors: realised green, in progress blue, budget yellow.
- Timesheet in progress excludes invoiced lines, so realised (invoiced) and in progress (billable, not yet invoiced) are mutually exclusive.
- Task and MO pivots now drill down to the task / manufacturing order record.
