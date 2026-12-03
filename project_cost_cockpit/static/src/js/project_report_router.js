/** @odoo-module **/

/**
 * Shared drill-down routing for the project cost cockpit reports.
 *
 * Both the pivot and the graph views use this router so that clicking a row
 * (pivot) or a bar (graph) opens the same next-level report:
 *
 *   project report        -> project individual report (filtered on project)
 *   project individual    -> project task report / project mo report
 *   project task report   -> the task form
 *   project mo report     -> the manufacturing order form
 */

/**
 * Return the value of the first equality leaf on `field` in `domain`.
 *
 * @param {Array[]} domain
 * @param {string} field
 * @returns {any}
 */
function valueFromDomain(domain, field) {
    for (const leaf of domain || []) {
        if (Array.isArray(leaf) && leaf[0] === field && ["=", "=="].includes(leaf[1])) {
            return leaf[2];
        }
    }
    return null;
}

/**
 * @param {number} projectId
 * @returns {Object}
 */
function individualReportAction(projectId) {
    return {
        type: "ir.actions.act_window",
        name: "Project Individual Report",
        res_model: "project.cost.report.type",
        views: [[false, "graph"], [false, "pivot"]],
        view_mode: "graph,pivot",
        target: "current",
        context: { search_default_project_id: projectId },
    };
}

/**
 * @param {number} projectId
 * @returns {Object}
 */
function taskReportAction(projectId) {
    return {
        type: "ir.actions.act_window",
        name: "Project Task Report",
        res_model: "project.cost.report.task",
        views: [[false, "graph"], [false, "pivot"]],
        view_mode: "graph,pivot",
        target: "current",
        context: { search_default_project_id: projectId },
    };
}

/**
 * @param {number} projectId
 * @returns {Object}
 */
function moReportAction(projectId) {
    return {
        type: "ir.actions.act_window",
        name: "Project MO Report",
        res_model: "project.cost.report.production",
        views: [[false, "graph"], [false, "pivot"]],
        view_mode: "graph,pivot",
        target: "current",
        context: { search_default_project_id: projectId },
    };
}

/**
 * @param {string} resModel
 * @param {number} resId
 * @param {string} name
 * @returns {Object}
 */
function openRecordAction(resModel, resId, name) {
    return {
        type: "ir.actions.act_window",
        name,
        res_model: resModel,
        res_id: resId,
        views: [[false, "form"]],
        view_mode: "form",
        target: "current",
    };
}

/**
 * Resolve the next-level action for a report row, given its domain.
 *
 * @param {string} resModel the current report model
 * @param {Array[]} domain the domain of the clicked row/bar
 * @returns {Object|undefined} the action to open, or undefined to fall back
 */
export function getDrilldownAction(resModel, domain) {
    switch (resModel) {
        case "project.cost.report.project": {
            const projectId = valueFromDomain(domain, "project_id");
            return projectId && individualReportAction(projectId);
        }
        case "project.cost.report.type": {
            const projectId = valueFromDomain(domain, "project_id");
            const recordType = valueFromDomain(domain, "record_type");
            if (!projectId || !recordType) {
                return undefined;
            }
            return recordType === "task"
                ? taskReportAction(projectId)
                : moReportAction(projectId);
        }
        case "project.cost.report.task": {
            const taskId = valueFromDomain(domain, "task_id");
            return taskId && openRecordAction("project.task", taskId, "Task");
        }
        case "project.cost.report.production": {
            const productionId = valueFromDomain(domain, "production_id");
            return (
                productionId &&
                openRecordAction("mrp.production", productionId, "Manufacturing Order")
            );
        }
        default:
            return undefined;
    }
}
