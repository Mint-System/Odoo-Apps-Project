/** @odoo-module **/

import { registry } from "@web/core/registry";
import { _t } from "@web/core/l10n/translation";
import { sortBy } from "@web/core/utils/arrays";
import { GraphModel } from "@web/views/graph/graph_model";
import { GraphRenderer } from "@web/views/graph/graph_renderer";
import { graphView } from "@web/views/graph/graph_view";
import { getDrilldownAction } from "./project_report_router";

const SEP = " / ";

// Fixed bar colors per report measure.
const MEASURE_COLORS = {
    realised: "#28a745", // green
    in_progress: "#0d6efd", // blue
    budget: "#ffc107", // yellow
};

// X-axis label colors, derived from the project status.
const STATUS_COLORS = {
    off_track: "#dc3545", // red
    at_risk: "#ffc107", // yellow
};
const STATUS_COLOR_DEFAULT = "#28a745"; // green

/**
 * Graph model that renders every report measure as a side-by-side bar.
 *
 * The stock graph renders a single measure. Here we read all the measures
 * declared in the graph arch (realised, in_progress, budget) and expose one
 * dataset per measure, so each x-axis label gets three grouped bars.
 */
export class ProjectReportGraphModel extends GraphModel {
    /**
     * @override
     */
    _buildMetaData(params) {
        const metaData = super._buildMetaData(params);
        // Measures to render as separate bars, taken from the arch.
        metaData.graphMeasures = metaData.viewMeasures.length
            ? metaData.viewMeasures
            : [metaData.measure];
        return metaData;
    }

    /**
     * @override
     */
    async _loadDataPoints(metaData) {
        const { domains, fields, graphMeasures, groupBy, resModel } = metaData;
        const groupBySpecs = groupBy.map((gb) => gb.spec);
        const groupByFields = groupBy.map((gb) => gb.fieldName);
        const measures = graphMeasures.map((name) => `${name}:sum`);

        // Build a map of group values -> project status. The status is not an
        // aggregate, so it cannot be returned by read_group and is read once.
        const statusByKey = await this._loadStatusByKey(resModel, groupByFields, domains);

        const proms = domains.map(async (domain, originIndex) => {
            const data = await this.orm.webReadGroup(
                resModel,
                domain.arrayRepr,
                measures,
                groupBySpecs,
                {
                    lazy: false,
                    context: { ...this.searchParams.context },
                }
            );
            const dataPoints = [];
            for (const group of data.groups) {
                const labels = [];
                const keyParts = [];
                for (const gb of groupBy) {
                    const val = group[gb.spec];
                    if (fields[gb.fieldName]?.type === "many2one" && val) {
                        labels.push(val[1]);
                        keyParts.push(val[0]);
                    } else {
                        labels.push(val);
                        keyParts.push(val);
                    }
                }
                const values = {};
                for (const name of graphMeasures) {
                    values[name] = group[name] || 0;
                }
                dataPoints.push({
                    count: group.__count,
                    domain: group.__domain,
                    labels,
                    lastUpdateStatus: statusByKey[JSON.stringify(keyParts)],
                    originIndex,
                    values,
                });
            }
            return dataPoints;
        });
        const results = await Promise.all(proms);
        return results.flat();
    }

    /**
     * Read the project status for every row of the report, keyed by the
     * values of the group by fields.
     *
     * @param {string} resModel
     * @param {string[]} groupByFields
     * @param {Object[]} domains
     * @returns {Object} map of JSON(group values) -> last_update_status
     */
    async _loadStatusByKey(resModel, groupByFields, domains) {
        const specification = { last_update_status: {} };
        for (const field of groupByFields) {
            specification[field] = {};
        }
        const statusByKey = {};
        const proms = domains.map((domain) =>
            this.orm.webSearchRead(resModel, domain.arrayRepr, {
                specification,
                context: { ...this.searchParams.context },
            })
        );
        const results = await Promise.all(proms);
        for (const result of results) {
            for (const record of result.records) {
                const keyParts = groupByFields.map((field) => {
                    const val = record[field];
                    return Array.isArray(val) ? val[0] : val;
                });
                statusByKey[JSON.stringify(keyParts)] = record.last_update_status;
            }
        }
        return statusByKey;
    }

    /**
     * @override
     */
    _getData(dataPoints) {
        const { graphMeasures, measures } = this.metaData;

        // Collect the x-axis labels, keeping a stable order.
        let labels = [];
        const labelIndex = {};
        const labelOf = (dataPt) => dataPt.labels.join(SEP) || _t("Total");
        let labelStatus = [];
        for (const dataPt of dataPoints) {
            const key = JSON.stringify(dataPt.labels);
            if (labelIndex[key] === undefined) {
                labelIndex[key] = labels.length;
                labels.push(labelOf(dataPt));
                labelStatus.push(dataPt.lastUpdateStatus);
            }
        }

        const datasets = [];
        for (const name of graphMeasures) {
            const dataset = {
                label: measures[name]?.string || name,
                measureName: name,
                data: new Array(labels.length).fill(0),
                trueLabels: [...labels],
                domains: new Array(labels.length).fill([]),
                originIndex: 0,
            };
            for (const dataPt of dataPoints) {
                const index = labelIndex[JSON.stringify(dataPt.labels)];
                dataset.data[index] = dataPt.values[name];
                dataset.domains[index] = dataPt.domain;
            }
            datasets.push(dataset);
        }

        // Respect the optional graph order (ASC/DESC) based on the totals.
        const { order } = this.metaData;
        if (order) {
            const totals = labels.map((_, i) =>
                datasets.reduce((sum, ds) => sum + (ds.data[i] || 0), 0)
            );
            const indexes = labels.map((_, i) => i);
            const sorted = sortBy(indexes, (i) => totals[i], order.toLowerCase());
            labels = sorted.map((i) => labels[i]);
            labelStatus = sorted.map((i) => labelStatus[i]);
            for (const dataset of datasets) {
                dataset.data = sorted.map((i) => dataset.data[i]);
                dataset.trueLabels = sorted.map((i) => dataset.trueLabels[i]);
                dataset.domains = sorted.map((i) => dataset.domains[i]);
            }
        }

        // Keep the project status per label so the renderer can color the
        // x-axis ticks (off_track red, at_risk yellow, otherwise green).
        this.labelStatus = labelStatus;

        return { labels, datasets, exceeds: false };
    }
}

/**
 * Graph renderer that drills down to the next-level report on a bar click,
 * mirroring the pivot table behaviour.
 */
export class ProjectReportGraphRenderer extends GraphRenderer {
    /**
     * Stack the realised and in-progress bars on top of each other while the
     * budget bar stays beside them.
     *
     * @override
     */
    getBarChartData() {
        const data = super.getBarChartData();
        const stackedMeasures = new Set(["realised", "in_progress"]);
        for (const dataset of data.datasets) {
            dataset.stack = stackedMeasures.has(dataset.measureName)
                ? "realised_progress"
                : dataset.measureName;
            const color = MEASURE_COLORS[dataset.measureName];
            if (color) {
                dataset.backgroundColor = color;
                dataset.hoverBackgroundColor = color;
                dataset.borderColor = color;
            }
        }
        return data;
    }

    /**
     * Enable stacking on the axes so the `stack` groups defined in
     * getBarChartData are actually stacked by Chart.js.
     *
     * @override
     */
    getScaleOptions() {
        const scales = super.getScaleOptions();
        for (const axis of Object.values(scales)) {
            if (axis && typeof axis === "object") {
                axis.stacked = true;
            }
        }
        // Color the x-axis labels from the project status.
        const statuses = this.model.labelStatus || [];
        if (scales.x?.ticks) {
            scales.x.ticks.color = (context) =>
                STATUS_COLORS[statuses[context.index]] || STATUS_COLOR_DEFAULT;
        }
        return scales;
    }

    /**
     * Show the measure of the hovered bar as the tooltip header, so that each
     * bar carries its own label (Realised / In Progress / Budget).
     *
     * @override
     */
    customTooltip(data, metaData, context) {
        const [dataPoint] = context.tooltip.dataPoints || [];
        const dataset = dataPoint && data.datasets[dataPoint.datasetIndex];
        if (dataset?.measureName) {
            metaData = { ...metaData, measure: dataset.measureName };
        }
        return super.customTooltip(data, metaData, context);
    }

    /**
     * @override
     */
    onGraphClickedFinal(domain) {
        const action = getDrilldownAction(this.model.metaData.resModel, domain);
        if (action) {
            this.actionService.doAction(action);
            return;
        }
        super.onGraphClickedFinal(domain);
    }
}

const projectReportGraphView = {
    ...graphView,
    Model: ProjectReportGraphModel,
    Renderer: ProjectReportGraphRenderer,
};

registry.category("views").add("project_report_graph", projectReportGraphView);
