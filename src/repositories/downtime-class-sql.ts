/**
 * Classification of machine events in SQL (migration 015). One expression resolves the standardized reason of a
 * DownTime event from the active mappings: same description (upper-cased, trimmed; '' for none), the event's machine
 * first, then every machine, on the event start date, latest effective start first. Events of other statuses and
 * unclassified descriptions resolve to NULL.
 */
export const mappedReasonId = (f = 'f') => `CASE WHEN ${f}.status = 'DownTime' THEN (
  SELECT m.reason_id FROM downtime_reason_mappings m
  WHERE m.superseded_at IS NULL AND m.source_key = upper(trim(COALESCE(${f}.downtime_reason, '')))
    AND (m.machine IS NULL OR upper(m.machine) = upper(${f}.machine))
    AND (m.effective_from IS NULL OR m.effective_from <= ${f}.start_date)
    AND (m.effective_to IS NULL OR m.effective_to >= ${f}.start_date)
  ORDER BY m.machine IS NULL, m.effective_from IS NULL, m.effective_from DESC, m.id DESC LIMIT 1) END`;

/** Joins the standardized reason of each event as `dr` (NULL columns when unclassified). */
export const classJoin = (f = 'f') => `LEFT JOIN downtime_reasons dr ON dr.id = ${mappedReasonId(f)} LEFT JOIN departments dd ON dd.id = dr.department_id`;

/** Standardized reason columns returned with grouped event rows (see DayRow). */
export const CLASS_COLUMNS =
  'dr.id AS std_id, dr.name AS std_name, dr.planned AS std_planned, dr.oee_treatment AS std_treatment, dr.category AS std_category, dd.name AS std_department, dr.loss_category AS std_loss';
export const CLASS_GROUP = 'dr.id, dr.name, dr.planned, dr.oee_treatment, dr.category, dd.name, dr.loss_category';

/**
 * Unplanned downtime: DownTime whose standardized reason is unplanned, or that is still unclassified (counted as
 * unplanned by the plant decision of 2026-12-08). Needs classJoin().
 */
export const UNPLANNED_SQL = (f = 'f') => `${f}.status = 'DownTime' AND COALESCE(dr.planned, 0) = 0`;
