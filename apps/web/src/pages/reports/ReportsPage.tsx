import type { ObservationDTO as Observation, ReportDTO as Report } from "@health-vitals/contracts";
import {
  Activity,
  AlertCircle,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderUp,
  RefreshCw,
  Search,
} from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { useReportObservationsQuery, useReportsQuery } from "@/api/queries";
import { SortButton } from "@/components/SortButton";
import { Badge, Button, buttonVariants } from "@/components/ui";
import { cn } from "@/utils/cn";
import { getLocalizedApiError } from "@/utils/errors";
import { formatReferenceRange } from "@/utils/formatters";
import { type ReportSortField, type SortDirection, sortReports } from "@/utils/tableSort";

const ITEMS_PER_PAGE = 10;
const OBS_PER_PAGE = 6;
const SKELETON_ROWS = ["rep-1", "rep-2", "rep-3", "rep-4", "rep-5", "rep-6"] as const;

const InterpretationPill: React.FC<{ interpretation: string | null }> = ({ interpretation }) => {
  const { t } = useTranslation("reports");

  if (!interpretation) {
    return <span className="text-xs text-on-surface-variant">—</span>;
  }

  const normalized = interpretation.trim().toLowerCase();
  if (normalized === "high" || normalized === "low" || normalized === "abnormal") {
    const label =
      normalized === "high"
        ? t("interpretations.high")
        : normalized === "low"
          ? t("interpretations.low")
          : interpretation;

    return (
      <Badge tone="error" icon={<AlertCircle className="w-3 h-3 text-error shrink-0" />}>
        {label}
      </Badge>
    );
  }

  if (normalized === "normal") {
    return (
      <Badge tone="success" icon={<CheckCircle2 className="w-3 h-3 text-success shrink-0" />}>
        {t("interpretations.normal")}
      </Badge>
    );
  }

  return <Badge tone="neutral">{interpretation}</Badge>;
};

interface ReportsListBodyProps {
  loading: boolean;
  hasError: boolean;
  errorMessage?: string;
  reports: Report[];
  expandedReportId: string | null;
  onRetry: () => void;
  onToggleReport: (reportId: string) => void;
}

const ReportsListBody: React.FC<ReportsListBodyProps> = ({
  loading,
  hasError,
  errorMessage,
  reports,
  expandedReportId,
  onRetry,
  onToggleReport,
}) => {
  const { t } = useTranslation(["reports", "common"]);

  if (loading) {
    return (
      <div
        role="status"
        aria-label={t("common:status.loading")}
        className="divide-y divide-outline-variant"
      >
        {SKELETON_ROWS.map((key) => (
          <div
            key={key}
            className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_120px_180px_150px_32px] gap-3 md:gap-4 px-6 py-4 items-center"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg skeleton-shimmer shrink-0" />
              <div className="h-4 w-48 max-w-full rounded-md skeleton-shimmer" />
            </div>
            <div className="h-3.5 w-20 rounded-md skeleton-shimmer" />
            <div className="h-3.5 w-28 rounded-md skeleton-shimmer" />
            <div className="h-6 w-24 rounded-full skeleton-shimmer" />
            <div className="hidden md:block h-4 w-4 rounded skeleton-shimmer" />
          </div>
        ))}
      </div>
    );
  }

  if (hasError) {
    return (
      <div className="p-12 text-center flex flex-col items-center space-y-3">
        <div className="w-12 h-12 rounded-2xl bg-error-container border border-error-border text-error flex items-center justify-center">
          <AlertCircle className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-base font-bold text-on-surface">
            {t("reports:error.title")}
          </h2>
          <p className="text-sm text-on-surface-variant max-w-md">
            {errorMessage ?? t("reports:error.message")}
          </p>
        </div>
        <Button onClick={onRetry} disabled={loading} className="py-2">
          <RefreshCw className={`w-4 h-4 ${loading ? "animate-spin" : ""}`} />
          {loading ? t("common:status.loading") : t("reports:error.retryCta")}
        </Button>
      </div>
    );
  }

  if (reports.length === 0) {
    return (
      <div className="p-12 text-center flex flex-col items-center space-y-4">
        <div className="w-12 h-12 rounded-2xl bg-primary-soft border border-primary-container text-primary flex items-center justify-center">
          <FileText className="w-6 h-6" />
        </div>
        <div className="space-y-1">
          <h2 className="font-display text-base font-bold text-on-surface">
            {t("reports:empty.title")}
          </h2>
          <p className="text-sm text-on-surface-variant max-w-sm">{t("reports:empty.subtitle")}</p>
        </div>
        <Link to="/files" className={buttonVariants()}>
          <FolderUp className="w-4 h-4" />
          {t("reports:empty.uploadCta")}
        </Link>
      </div>
    );
  }

  return (
    <div className="divide-y divide-outline-variant">
      {reports.map((report) => (
        <ReportRow
          key={report.id}
          report={report}
          isExpanded={expandedReportId === report.id}
          onToggle={() => onToggleReport(report.id)}
        />
      ))}
    </div>
  );
};

export const ReportsPage: React.FC = () => {
  const { t, i18n } = useTranslation(["reports", "common"]);
  const [searchParams] = useSearchParams();
  const linkedReportId = searchParams.get("reportId");
  const [currentPage, setCurrentPage] = useState(1);
  const [searchQuery, setSearchQuery] = useState("");
  const [expandedReportId, setExpandedReportId] = useState<string | null>(linkedReportId);
  const [sortField, setSortField] = useState<ReportSortField>("date");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");

  useEffect(() => {
    if (linkedReportId) {
      setExpandedReportId(linkedReportId);
    }
  }, [linkedReportId]);

  const locale = i18n.language || "pt-BR";
  const reportsQuery = useReportsQuery();
  const reports = reportsQuery.data ?? [];
  const loading = reportsQuery.isPending;
  const hasError = reportsQuery.isError;

  const toggleReport = (reportId: string) => {
    setExpandedReportId((prev) => (prev === reportId ? null : reportId));
  };

  const handleSort = (field: ReportSortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDirection(field === "fileName" || field === "lab_name" ? "asc" : "desc");
    }
    setCurrentPage(1);
  };

  const filteredReports = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      return reports;
    }
    return reports.filter(
      (report) =>
        report.fileName.toLowerCase().includes(query) ||
        (report.lab_name ?? "").toLowerCase().includes(query),
    );
  }, [reports, searchQuery]);

  const sortedReports = useMemo(
    () => sortReports(filteredReports, sortField, sortDirection, locale),
    [filteredReports, sortField, sortDirection, locale],
  );

  const totalPages = Math.max(1, Math.ceil(sortedReports.length / ITEMS_PER_PAGE));
  const currentReports = sortedReports.slice(
    (currentPage - 1) * ITEMS_PER_PAGE,
    currentPage * ITEMS_PER_PAGE,
  );
  const hasLoadedReports = !loading && !hasError;
  const showTotalCount = hasLoadedReports && reports.length > 0;
  const showMobileSort = hasLoadedReports && sortedReports.length > 1;
  const showPagination = hasLoadedReports && totalPages > 1;

  return (
    <div className="max-w-[1380px] mx-auto flex flex-col space-y-4 pb-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div className="space-y-0.5">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-on-surface tracking-tight">
            {t("reports:title")}
          </h1>
          <p className="text-xs sm:text-sm text-on-surface-variant">{t("reports:subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 self-start sm:self-auto">
          {showTotalCount && (
            <div className="relative w-full sm:w-64">
              <Search
                aria-hidden="true"
                className="w-3.5 h-3.5 text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => {
                  setSearchQuery(event.target.value);
                  setCurrentPage(1);
                }}
                aria-label={t("reports:searchLabel")}
                placeholder={t("reports:searchPlaceholder")}
                className="w-full pl-8 pr-2.5 py-1.5 text-xs rounded-md border border-outline-variant bg-surface-elevated text-on-surface placeholder:text-on-surface-variant focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
              />
            </div>
          )}

          {showTotalCount && (
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-surface-elevated border border-outline-variant text-xs text-on-surface-variant">
              <span>{t("reports:totalReports")}</span>
              <span className="font-mono font-bold text-on-surface tabular-nums">
                {reports.length}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Mobile Sort Controls */}
      {showMobileSort && (
        <div className="flex md:hidden items-center flex-wrap gap-1.5">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-surface-elevated border border-outline-variant rounded-xl">
            <SortButton
              label={t("reports:table.reportName")}
              active={sortField === "fileName"}
              direction={sortDirection}
              onClick={() => handleSort("fileName")}
              className="px-2.5 py-1.5 rounded-lg"
            />
            <SortButton
              label={t("reports:table.date")}
              active={sortField === "date"}
              direction={sortDirection}
              onClick={() => handleSort("date")}
              className="px-2.5 py-1.5 rounded-lg"
            />
            <SortButton
              label={t("reports:table.lab")}
              active={sortField === "lab_name"}
              direction={sortDirection}
              onClick={() => handleSort("lab_name")}
              className="px-2.5 py-1.5 rounded-lg"
            />
            <SortButton
              label={t("reports:table.observations")}
              active={sortField === "observationsCount"}
              direction={sortDirection}
              onClick={() => handleSort("observationsCount")}
              className="px-2.5 py-1.5 rounded-lg"
            />
          </div>
        </div>
      )}

      {/* Reports Card */}
      <div className="bg-surface-elevated rounded-lg border border-outline-variant shadow-card overflow-hidden">
        {/* Desktop Column Headers */}
        <div className="hidden md:grid md:grid-cols-[minmax(0,1fr)_120px_180px_150px_32px] gap-4 px-5 py-2.5 border-b border-outline-variant bg-surface-variant text-caption font-semibold text-on-surface-variant uppercase tracking-wider items-center">
          <div>
            <SortButton
              label={t("reports:table.reportName")}
              active={sortField === "fileName"}
              direction={sortDirection}
              onClick={() => handleSort("fileName")}
            />
          </div>
          <div>
            <SortButton
              label={t("reports:table.date")}
              active={sortField === "date"}
              direction={sortDirection}
              onClick={() => handleSort("date")}
            />
          </div>
          <div>
            <SortButton
              label={t("reports:table.lab")}
              active={sortField === "lab_name"}
              direction={sortDirection}
              onClick={() => handleSort("lab_name")}
            />
          </div>
          <div>
            <SortButton
              label={t("reports:table.observations")}
              active={sortField === "observationsCount"}
              direction={sortDirection}
              onClick={() => handleSort("observationsCount")}
            />
          </div>
          <div className="sr-only">{t("reports:table.observations")}</div>
        </div>

        {/* Body */}
        <ReportsListBody
          loading={loading}
          hasError={hasError}
          errorMessage={
            hasError
              ? getLocalizedApiError(reportsQuery.error, t, "reports:error.message")
              : undefined
          }
          reports={currentReports}
          expandedReportId={expandedReportId}
          onRetry={() => void reportsQuery.refetch()}
          onToggleReport={toggleReport}
        />

        {/* Pagination */}
        {showPagination && (
          <div className="px-6 py-3.5 border-t border-outline-variant flex items-center justify-between bg-surface">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={currentPage === 1}
              className="font-semibold gap-1.5"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
              {t("common:pagination.previous")}
            </Button>
            <span className="text-xs font-medium text-on-surface-variant tabular-nums">
              {t("common:pagination.pageOf", { current: currentPage, total: totalPages })}
            </span>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={currentPage === totalPages}
              className="font-semibold gap-1.5"
            >
              {t("common:pagination.next")}
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};

interface ReportObservationsPanelProps {
  observations: Observation[];
  obsLoading: boolean;
  hasObsError: boolean;
  errorMessage?: string;
  fetched: boolean;
  obsPage: number;
  onRetry: () => void;
  onPageChange: (nextPage: number) => void;
}

const ReportObservationsPanel: React.FC<ReportObservationsPanelProps> = ({
  observations,
  obsLoading,
  hasObsError,
  errorMessage,
  fetched,
  obsPage,
  onRetry,
  onPageChange,
}) => {
  const { t } = useTranslation(["reports", "common"]);
  const totalObsPages = Math.max(1, Math.ceil(observations.length / OBS_PER_PAGE));
  const currentObs = observations.slice((obsPage - 1) * OBS_PER_PAGE, obsPage * OBS_PER_PAGE);

  const renderBody = () => {
    if (obsLoading) {
      return (
        <div className="p-4 space-y-2.5">
          <div className="h-8 w-full rounded-lg skeleton-shimmer" />
          <div className="h-8 w-full rounded-lg skeleton-shimmer" />
          <div className="h-8 w-full rounded-lg skeleton-shimmer" />
        </div>
      );
    }

    if (hasObsError) {
      return (
        <div className="p-6 text-center space-y-2.5">
          <p className="text-sm text-on-error-container">
            {errorMessage ?? t("reports:expanded.errorLoading")}
          </p>
          <Button size="sm" onClick={onRetry} disabled={obsLoading}>
            <RefreshCw className={`w-3.5 h-3.5 ${obsLoading ? "animate-spin" : ""}`} />
            {obsLoading ? t("common:status.loading") : t("common:actions.retry")}
          </Button>
        </div>
      );
    }

    if (observations.length === 0) {
      return (
        <div className="p-6 text-center text-xs text-on-surface-variant">
          {t("reports:expanded.noObservations")}
        </div>
      );
    }

    return (
      <>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="text-caption font-semibold text-on-surface-variant uppercase tracking-wider bg-surface border-b border-outline-variant">
              <tr>
                <th className="px-4 py-2.5">{t("reports:expanded.testName")}</th>
                <th className="px-4 py-2.5 text-right">{t("reports:expanded.value")}</th>
                <th className="px-4 py-2.5">{t("reports:expanded.unit")}</th>
                <th className="px-4 py-2.5">{t("reports:expanded.reference")}</th>
                <th className="px-4 py-2.5">{t("reports:expanded.interpretation")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-outline-variant/70">
              {currentObs.map((obs) => (
                <tr key={obs.id} className="hover:bg-surface/60 transition-colors">
                  <td className="px-4 py-2.5 font-medium text-on-surface">{obs.name}</td>
                  <td className="px-4 py-2.5 text-right font-mono font-semibold text-on-surface tabular-nums">
                    {obs.value}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-on-surface-variant">
                    {obs.unit || "—"}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-xs text-on-surface-variant tabular-nums">
                    {formatReferenceRange(obs.reference_low, obs.reference_high, {
                      emptyFallback: "—",
                      formatNumbers: false,
                    })}
                  </td>
                  <td className="px-4 py-2.5">
                    <InterpretationPill interpretation={obs.interpretation} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {totalObsPages > 1 && (
          <div className="px-4 py-2.5 border-t border-outline-variant flex items-center justify-end gap-2 bg-surface/60">
            <Button
              variant="secondary"
              size="icon"
              onClick={() => onPageChange(Math.max(1, obsPage - 1))}
              disabled={obsPage === 1}
              aria-label={t("common:pagination.previous")}
              className="p-1.5"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </Button>
            <span className="text-xs font-medium text-on-surface-variant tabular-nums px-1">
              {obsPage} / {totalObsPages}
            </span>
            <Button
              variant="secondary"
              size="icon"
              onClick={() => onPageChange(Math.min(totalObsPages, obsPage + 1))}
              disabled={obsPage === totalObsPages}
              aria-label={t("common:pagination.next")}
              className="p-1.5"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </Button>
          </div>
        )}
      </>
    );
  };

  return (
    <div className="bg-surface px-4 sm:px-6 py-4 border-t border-outline-variant">
      <div className="bg-surface-elevated rounded-lg border border-outline-variant overflow-hidden">
        <div className="px-4 py-2.5 border-b border-outline-variant bg-surface-variant flex items-center justify-between">
          <span className="text-xs font-semibold text-primary uppercase tracking-wider flex items-center gap-2">
            <Activity className="w-3.5 h-3.5" />
            {t("reports:expanded.extractedObservations")}
          </span>
          {fetched && !hasObsError && (
            <span className="font-mono text-caption font-medium text-on-surface-variant tabular-nums">
              {t("reports:expanded.totalCount", { count: observations.length })}
            </span>
          )}
        </div>
        {renderBody()}
      </div>
    </div>
  );
};

interface ReportRowProps {
  report: Report;
  isExpanded: boolean;
  onToggle: () => void;
}

const ReportRow: React.FC<ReportRowProps> = ({ report, isExpanded, onToggle }) => {
  const { t } = useTranslation(["reports", "common"]);
  const [obsPage, setObsPage] = useState(1);

  const observationsQuery = useReportObservationsQuery(report.id, isExpanded);
  const observations = observationsQuery.data ?? [];
  const obsLoading = observationsQuery.isPending;
  const hasObsError = observationsQuery.isError;
  const fetched = observationsQuery.isSuccess;

  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isExpanded}
        className={cn(
          "w-full text-left flex flex-col md:grid md:grid-cols-[minmax(0,1fr)_120px_180px_150px_32px] gap-2.5 md:gap-4 px-5 sm:px-6 py-4 md:items-center transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary/30",
          isExpanded ? "bg-primary-soft/70" : "bg-surface-elevated hover:bg-surface",
        )}
      >
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={cn(
              "w-9 h-9 rounded-lg border flex items-center justify-center shrink-0 transition-colors",
              isExpanded
                ? "bg-primary text-on-primary border-primary"
                : "bg-primary-soft border-primary-container text-primary",
            )}
          >
            <FileText className="w-4 h-4" />
          </div>
          <span className="text-sm font-semibold text-on-surface truncate" title={report.fileName}>
            {report.fileName}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pl-12 md:pl-0 md:contents">
          <div className="text-xs font-mono font-medium text-on-surface-variant tabular-nums">
            {report.date}
          </div>

          <div className="flex items-center gap-1.5 text-sm text-on-surface min-w-0">
            <Building2 className="w-3.5 h-3.5 text-on-surface-variant shrink-0 md:hidden" />
            {report.lab_name ? (
              <span className="truncate" title={report.lab_name}>
                {report.lab_name}
              </span>
            ) : (
              <span className="text-xs text-on-surface-variant italic">
                {t("reports:unknownLab")}
              </span>
            )}
          </div>

          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-surface-variant text-on-surface border border-outline-variant tabular-nums">
              {t("reports:observationsCount", { count: report.observationsCount })}
            </span>
          </div>

          <div className="ml-auto md:ml-0 flex justify-end text-on-surface-variant">
            <ChevronDown
              className={cn(
                "w-4 h-4 transition-transform duration-150",
                isExpanded && "rotate-180 text-primary",
              )}
            />
          </div>
        </div>
      </button>

      {isExpanded && (
        <ReportObservationsPanel
          observations={observations}
          obsLoading={obsLoading}
          hasObsError={hasObsError}
          errorMessage={
            hasObsError
              ? getLocalizedApiError(observationsQuery.error, t, "reports:expanded.errorLoading")
              : undefined
          }
          fetched={fetched}
          obsPage={obsPage}
          onRetry={() => void observationsQuery.refetch()}
          onPageChange={setObsPage}
        />
      )}
    </div>
  );
};
