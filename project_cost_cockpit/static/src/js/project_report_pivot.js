/** @odoo-module **/

import { registry } from "@web/core/registry";
import { PivotRenderer } from "@web/views/pivot/pivot_renderer";
import { pivotView } from "@web/views/pivot/pivot_view";
import { getDrilldownAction } from "./project_report_router";

/**
 * Pivot renderer that opens the next-level report on a cell click instead of
 * the default list/form view.
 */
class ProjectReportPivotRenderer extends PivotRenderer {
    onOpenView(cell) {
        if (cell.value === undefined || this.model.metaData.disableLinking) {
            return;
        }
        const group = {
            rowValues: cell.groupId[0],
            colValues: cell.groupId[1],
            originIndex: cell.originIndexes[0],
        };
        const domain = this.model.getGroupDomain(group);
        const action = getDrilldownAction(this.model.metaData.resModel, domain);
        if (action) {
            this.actionService.doAction(action);
            return;
        }
        return super.onOpenView(cell);
    }
}

const projectReportPivotView = Object.assign({}, pivotView, {
    Renderer: ProjectReportPivotRenderer,
});

registry.category("views").add("project_report_pivot", projectReportPivotView);
registry.category("views").add("project_individual_report_pivot", projectReportPivotView);
