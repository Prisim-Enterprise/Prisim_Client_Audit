// PRISIM audit report PDF. Uses pdf-lib with the standard Helvetica fonts so
// it runs unchanged in Supabase Edge Functions (Deno) and in the browser.

import { degrees, PDFDocument, type PDFFont, type PDFPage, rgb, StandardFonts } from "pdf-lib";
import type { PlatformSummary } from "../analytics/platform.ts";
import { scoreLabel } from "../audit/engine.ts";
import { formatMoney, formatMultiple, formatNumber, formatPercent, ratio, toPdfSafeText } from "../format.ts";

export type ReportFinding = {
  severity: "critical" | "high" | "medium" | "low" | "info";
  category: string;
  platform: string | null;
  title: string;
  description: string;
  recommendation: string;
  reviewerNote: string | null;
  status: string;
  estimatedImpact: number | null;
  impactCurrency: string | null;
  /** Engine 2.0: verified / indicative / benchmark / target / unavailable. */
  basis?: string | null;
  estimateLabel?: string | null;
  /** Short evidence lines (observed values, thresholds, gaps). */
  evidence?: string[];
};

export type ReportAccountKpis = {
  name: string;
  provider: string;
  currency: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  /** Platform-specific key result ("40 conversions", "12 leads, 3 purchases", "Unavailable"). */
  keyResult?: string;
  costPerResult?: number | null;
  roas?: number | null;
  roasLabel?: string | null;
};

export type ReportCampaign = {
  name: string;
  provider: string;
  currency: string | null;
  spend: number;
  impressions: number;
  clicks: number;
  conversions: number;
  conversionValue: number;
  /** Platform-specific: Google CTR; Meta link CTR. */
  ctr?: number | null;
  ctrLabel?: string;
  resultText?: string;
  costPerResult?: number | null;
  roas?: number | null;
  roasLabel?: string | null;
  available?: boolean;
};

export type ReportData = {
  tenantName: string;
  title: string;
  periodStart: string;
  periodEnd: string;
  generatedAt: string;
  published: boolean;
  overallScore: number | null;
  platformScores: Record<string, number>;
  categoryScores: Record<string, number>;
  summary: string | null;
  accounts: ReportAccountKpis[];
  findings: ReportFinding[];
  campaigns: ReportCampaign[];
  /** Per platform and currency (same module as the portal). Google and Meta are never combined. */
  platformSummaries?: PlatformSummary[];
  engineVersion: string;
  scoreStatus?: "scored" | "provisional" | "unscored";
  scoreReason?: string | null;
  dataConfidence?: { confidence: number; level: string; coverageRatio: number; explanation: string } | null;
  lastSuccessfulSync?: string | null;
  limitations?: string[];
  scoringMethod?: string | null;
  /** Engine 2.1: one entry per audited platform. Google and Meta are never combined. */
  platformScoring?: Array<{ provider: string; score: number | null; status: "scored" | "provisional" | "unscored"; reason: string | null }>;
  /** Category scores per platform (engine 2.1). */
  platformCategoryScores?: Record<string, Record<string, number>>;
  /** Demo fixtures only. Adds a watermark on every page. */
  synthetic?: boolean;
};

const PAGE = { width: 595.28, height: 841.89 };
const MARGIN = 48;
const CONTENT_WIDTH = PAGE.width - MARGIN * 2;

const COLORS = {
  ink: rgb(0.063, 0.102, 0.169),
  slate: rgb(0.392, 0.455, 0.545),
  light: rgb(0.886, 0.91, 0.941),
  faint: rgb(0.965, 0.973, 0.98),
  accent: rgb(0.067, 0.459, 0.392),
  accentLight: rgb(0.847, 0.953, 0.933),
  white: rgb(1, 1, 1),
  critical: rgb(0.745, 0.071, 0.235),
  high: rgb(0.851, 0.318, 0.055),
  medium: rgb(0.792, 0.541, 0.016),
  low: rgb(0.149, 0.388, 0.922),
  info: rgb(0.392, 0.455, 0.545),
};

const SEVERITY_LABEL: Record<ReportFinding["severity"], string> = {
  critical: "CRITICAL",
  high: "HIGH",
  medium: "MEDIUM",
  low: "LOW",
  info: "INFO",
};

const BASIS_LABEL: Record<string, string> = {
  verified: "Verified finding",
  indicative: "Indicative observation",
  benchmark: "Benchmark comparison",
  target: "Target comparison",
  unavailable: "Unavailable data",
};

const CATEGORY_LABEL: Record<string, string> = {
  tracking: "Conversion tracking",
  efficiency: "Cost efficiency",
  engagement: "Engagement & creative",
  structure: "Account structure",
  budget: "Budget management",
  trend: "Performance trend",
  data_quality: "Data quality",
};

function scoreColor(score: number) {
  if (score >= 85) return COLORS.accent;
  if (score >= 70) return COLORS.low;
  if (score >= 50) return COLORS.medium;
  return COLORS.critical;
}

type TextOptions = {
  size?: number;
  font?: PDFFont;
  color?: ReturnType<typeof rgb>;
  x?: number;
  width?: number;
  lineHeight?: number;
};

class Writer {
  page!: PDFPage;
  y = 0;
  pages: PDFPage[] = [];

  constructor(
    readonly doc: PDFDocument,
    readonly regular: PDFFont,
    readonly bold: PDFFont,
    readonly data: ReportData,
  ) {}

  newPage(withHeader = true) {
    this.page = this.doc.addPage([PAGE.width, PAGE.height]);
    this.pages.push(this.page);
    this.y = PAGE.height - MARGIN;
    if (withHeader) {
      this.page.drawText("PRISIM", { x: MARGIN, y: PAGE.height - 30, size: 9, font: this.bold, color: COLORS.accent });
      const right = toPdfSafeText(`${this.data.tenantName} - ${this.data.periodStart} to ${this.data.periodEnd}`);
      const width = this.regular.widthOfTextAtSize(right, 8);
      this.page.drawText(right, { x: PAGE.width - MARGIN - width, y: PAGE.height - 30, size: 8, font: this.regular, color: COLORS.slate });
      this.page.drawLine({
        start: { x: MARGIN, y: PAGE.height - 38 },
        end: { x: PAGE.width - MARGIN, y: PAGE.height - 38 },
        thickness: 0.5,
        color: COLORS.light,
      });
      this.y = PAGE.height - 66;
    }
  }

  ensure(height: number) {
    if (this.y - height < MARGIN + 24) this.newPage();
  }

  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const paragraph of toPdfSafeText(text).split("\n")) {
      const words = paragraph.split(/\s+/).filter(Boolean);
      let line = "";
      for (const word of words) {
        const candidate = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(candidate, size) <= width) {
          line = candidate;
          continue;
        }
        if (line) lines.push(line);
        // Break words longer than the line.
        let rest = word;
        while (font.widthOfTextAtSize(rest, size) > width && rest.length > 1) {
          let cut = rest.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(rest.slice(0, cut), size) > width) cut--;
          lines.push(rest.slice(0, cut));
          rest = rest.slice(cut);
        }
        line = rest;
      }
      lines.push(line);
    }
    return lines;
  }

  text(value: string, options: TextOptions = {}) {
    const size = options.size ?? 10;
    const font = options.font ?? this.regular;
    const x = options.x ?? MARGIN;
    const width = options.width ?? CONTENT_WIDTH - (x - MARGIN);
    const lineHeight = options.lineHeight ?? size * 1.45;
    for (const line of this.wrap(value, font, size, width)) {
      this.ensure(lineHeight);
      this.page.drawText(line, { x, y: this.y - size, size, font, color: options.color ?? COLORS.ink });
      this.y -= lineHeight;
    }
  }

  heading(value: string, kicker?: string) {
    this.ensure(60);
    if (kicker) {
      this.text(kicker.toUpperCase(), { size: 8, font: this.bold, color: COLORS.accent });
      this.y -= 2;
    }
    this.text(value, { size: 18, font: this.bold });
    this.y -= 8;
  }

  space(amount: number) {
    this.y -= amount;
  }
}

function pill(writer: Writer, label: string, x: number, y: number, color: ReturnType<typeof rgb>) {
  const size = 7;
  const width = writer.bold.widthOfTextAtSize(label, size) + 10;
  writer.page.drawRectangle({ x, y: y - 3, width, height: 13, color });
  writer.page.drawText(label, { x: x + 5, y: y + 0.5, size, font: writer.bold, color: COLORS.white });
  return width;
}

function drawCover(writer: Writer) {
  const { data } = writer;
  writer.newPage(false);
  const page = writer.page;
  page.drawRectangle({ x: 0, y: PAGE.height - 300, width: PAGE.width, height: 300, color: COLORS.ink });
  page.drawText("PRISIM", { x: MARGIN, y: PAGE.height - 70, size: 14, font: writer.bold, color: COLORS.accentLight });
  page.drawText("CLIENT AUDIT PORTAL", { x: MARGIN, y: PAGE.height - 86, size: 8, font: writer.regular, color: COLORS.light });
  page.drawText("Advertising Audit Report", { x: MARGIN, y: PAGE.height - 160, size: 30, font: writer.bold, color: COLORS.white });
  writer.y = PAGE.height - 180;
  writer.text(data.tenantName, { size: 16, font: writer.regular, color: COLORS.accentLight });
  writer.text(`${data.title}  |  ${data.periodStart} to ${data.periodEnd}`, { size: 10, color: COLORS.light });

  const platforms = data.platformScoring && data.platformScoring.length > 0
    ? data.platformScoring
    : Object.entries(data.platformScores).map(([provider, score]) => ({ provider, score, status: (data.scoreStatus ?? "scored") as "scored" | "provisional" | "unscored", reason: null }));
  const statusText = (status: string, score: number | null) => (score === null || status === "unscored" ? "NOT SCORED" : status === "provisional" ? "PROVISIONAL" : "FINAL");
  const statusColor = (status: string, score: number | null) => (score === null || status === "unscored" ? COLORS.slate : status === "provisional" ? COLORS.high : COLORS.accent);
  const centerY = PAGE.height - 420;
  const ring = (centerX: number, score: number | null, radius: number) => {
    page.drawCircle({ x: centerX, y: centerY, size: radius, borderColor: COLORS.light, borderWidth: 9 });
    if (score === null) {
      const text = "Not scored";
      page.drawText(text, { x: centerX - writer.bold.widthOfTextAtSize(text, 11) / 2, y: centerY - 4, size: 11, font: writer.bold, color: COLORS.slate });
      return;
    }
    page.drawCircle({ x: centerX, y: centerY, size: radius, borderColor: scoreColor(score), borderWidth: 9, borderOpacity: 0.95 });
    const label = formatNumber(score, 0);
    page.drawText(label, { x: centerX - writer.bold.widthOfTextAtSize(label, 28) / 2, y: centerY - 6, size: 28, font: writer.bold, color: COLORS.ink });
    page.drawText("/ 100", { x: centerX - writer.regular.widthOfTextAtSize("/ 100", 8) / 2, y: centerY - 20, size: 8, font: writer.regular, color: COLORS.slate });
  };

  if (platforms.length <= 1) {
    // One platform (or a pre-2.1 audit): one score.
    const only = platforms[0];
    const score = only ? only.score : data.overallScore;
    const status = only ? only.status : data.scoreStatus ?? (score === null ? "unscored" : "scored");
    const centerX = MARGIN + 70;
    ring(centerX, score, 58);
    writer.y = centerY + 52;
    const textX = centerX + 100;
    writer.text(`${only ? (only.provider === "meta" ? "META ADS" : "GOOGLE ADS") : "OVERALL"} ACCOUNT HEALTH`, { x: textX, size: 8, font: writer.bold, color: COLORS.accent });
    writer.ensure(20);
    pill(writer, statusText(status, score), textX, writer.y - 10, statusColor(status, score));
    writer.space(18);
    writer.text(score === null ? "Not scored" : scoreLabel(score), { x: textX, size: 20, font: writer.bold });
    const reason = only?.reason ?? data.scoreReason;
    if (status !== "scored" && reason) writer.text(reason, { x: textX, size: 8.5, color: COLORS.slate, lineHeight: 11.5 });
  } else {
    // Google and Meta side by side, never averaged.
    platforms.forEach((item, index) => {
      const centerX = MARGIN + 70 + index * 250;
      ring(centerX, item.score, 52);
      const label = item.provider === "meta" ? "META ADS" : "GOOGLE ADS";
      page.drawText(label, { x: centerX - writer.bold.widthOfTextAtSize(label, 9) / 2, y: centerY + 72, size: 9, font: writer.bold, color: COLORS.accent });
      const status = statusText(item.status, item.score);
      const width = writer.bold.widthOfTextAtSize(status, 7) + 10;
      pill(writer, status, centerX - width / 2, centerY - 78, statusColor(item.status, item.score));
    });
    writer.y = centerY - 92;
    writer.text("Google Ads and Meta Ads are scored separately and are not combined into one number.", { size: 8.5, color: COLORS.slate });
  }
  if (data.dataConfidence) {
    writer.y = Math.min(writer.y, centerY - 70);
    writer.space(4);
    writer.text(
      `Data confidence (separate from performance): ${data.dataConfidence.level} (${formatNumber(data.dataConfidence.confidence, 0)}/100), ${formatPercent(data.dataConfidence.coverageRatio, 0)} of days known` +
        (data.lastSuccessfulSync ? `. Last successful sync ${data.lastSuccessfulSync.slice(0, 16).replace("T", " ")} UTC.` : "."),
      { size: 8.5, color: COLORS.slate, lineHeight: 12 },
    );
  }
  const urgentCount = data.findings.filter((finding) => finding.status !== "dismissed" && (finding.severity === "critical" || finding.severity === "high") && finding.category !== "data_quality").length;
  if (urgentCount > 0 && platforms.some((item) => item.score === null)) {
    writer.space(4);
    writer.text(
      `NOT SCORED DOES NOT MEAN HEALTHY: ${urgentCount} critical or high-priority finding${urgentCount === 1 ? "" : "s"} need action. See Findings and recommendations.`,
      { size: 9, font: writer.bold, color: COLORS.critical, lineHeight: 12 },
    );
  }
  const provisionalPlatforms = platforms.filter((item) => item.score !== null && item.status === "provisional");
  if (provisionalPlatforms.length > 0) {
    writer.space(4);
    const width = CONTENT_WIDTH;
    const lines = writer.wrap("PROVISIONAL: the data behind this score is incomplete or not fully verified. " + provisionalPlatforms.map((item) => item.reason ?? "").join(" "), writer.bold, 8.5, width - 16);
    const height = lines.length * 12 + 10;
    page.drawRectangle({ x: MARGIN, y: writer.y - height, width, height, color: rgb(1, 0.96, 0.86), borderColor: COLORS.high, borderWidth: 1 });
    let y = writer.y - 14;
    for (const line of lines) {
      page.drawText(line, { x: MARGIN + 8, y, size: 8.5, font: writer.bold, color: COLORS.ink });
      y -= 12;
    }
    writer.y -= height + 4;
  }

  const counts = severityCounts(data.findings);
  writer.y = Math.min(writer.y - 8, centerY - 150);
  let x = MARGIN;
  for (const severity of ["critical", "high", "medium", "low"] as const) {
    page.drawRectangle({ x, y: writer.y - 52, width: 116, height: 52, color: COLORS.faint, borderColor: COLORS.light, borderWidth: 0.5 });
    page.drawText(String(counts[severity] ?? 0), { x: x + 12, y: writer.y - 30, size: 20, font: writer.bold, color: COLORS[severity] });
    page.drawText(`${SEVERITY_LABEL[severity]} PRIORITY`, { x: x + 12, y: writer.y - 44, size: 7, font: writer.bold, color: COLORS.slate });
    x += 124;
  }

  writer.y = MARGIN + 90;
  if (!data.published) {
    writer.text("DRAFT - under PRISIM review. Not yet approved for client distribution.", { size: 9, font: writer.bold, color: COLORS.high });
  }
  writer.text(`Generated ${data.generatedAt.slice(0, 16).replace("T", " ")} UTC  |  Engine ${data.engineVersion}`, { size: 8, color: COLORS.slate });
  writer.text("Confidential - prepared for the named client by PRISIM.", { size: 8, color: COLORS.slate });
}

function drawSummary(writer: Writer) {
  const { data } = writer;
  writer.newPage();
  writer.heading("Executive summary", "Overview");
  writer.text(data.summary ?? "No summary was provided for this audit.", { size: 10.5, lineHeight: 16 });
  writer.space(16);

  // Per platform (and currency): Google and Meta results are never added together.
  for (const summary of data.platformSummaries ?? []) {
    const money = (value: number | null, digits = 2) => formatMoney(value, summary.currency, digits);
    writer.text(`${summary.provider === "meta" ? "META ADS" : "GOOGLE ADS"}${summary.currency ? ` (${summary.currency})` : ""}`, { size: 8, font: writer.bold, color: COLORS.accent });
    writer.space(4);
    const tiles: Array<[string, string]> = [["Spend", money(summary.spend, 0)], ["Impressions", formatNumber(summary.impressions)], ["CPM", money(summary.cpm)]];
    if (summary.google) {
      const google = summary.google;
      tiles.push(
        ["Clicks", formatNumber(google.clicks)],
        ["CTR", formatPercent(google.ctr)],
        ["Conversions", formatNumber(google.conversions, 0)],
        ["Cost / conversion", money(google.costPerConversion)],
        ["ROAS", google.conversionValue > 0 ? formatMultiple(google.roas) : "Not tracked"],
      );
    }
    if (summary.meta) {
      const meta = summary.meta;
      tiles.push(
        ["Link clicks", meta.linkClicks === null ? "Unavailable" : formatNumber(meta.linkClicks)],
        ["Link CTR", meta.linkClicks === null ? "Unavailable" : formatPercent(meta.linkCtr)],
      );
      for (const result of meta.results) {
        tiles.push([result.label, result.count === null ? "Unavailable" : formatNumber(result.count, 0)]);
        tiles.push([`Cost / ${result.singular}`, result.count === null ? "Unavailable" : money(result.cost)]);
      }
      if (meta.results.some((result) => result.family === "sales")) tiles.push(["Purchase ROAS", meta.purchaseRoas === null ? "Unavailable" : formatMultiple(meta.purchaseRoas)]);
    }
    drawTiles(writer, tiles);
    writer.space(6);
  }
  if ((data.platformSummaries ?? []).length > 1) {
    writer.text("Each platform is reported separately; conversions, clicks and spend are not added across platforms or currencies.", { size: 8.5, color: COLORS.slate });
  }

  if (data.dataConfidence) {
    writer.space(14);
    writer.text("DATA CONFIDENCE", { size: 8, font: writer.bold, color: COLORS.accent });
    writer.space(4);
    writer.text(data.dataConfidence.explanation, { size: 9, color: COLORS.slate, lineHeight: 13 });
  }

  writer.space(14);
  const groups: Array<[string, Record<string, number>]> = data.platformCategoryScores && Object.keys(data.platformCategoryScores).length > 0
    ? Object.entries(data.platformCategoryScores)
    : [["", data.categoryScores]];
  for (const [provider, scores] of groups) {
    writer.text(`SCORE BY AREA${provider ? ` - ${provider === "meta" ? "META ADS" : "GOOGLE ADS"}` : ""}`, { size: 8, font: writer.bold, color: COLORS.accent });
    writer.space(6);
    if (Object.keys(scores).length === 0) writer.text("No area had enough evidence to be scored.", { size: 9, color: COLORS.slate });
    for (const [category, value] of Object.entries(scores)) {
      writer.ensure(22);
      const y = writer.y - 10;
      writer.page.drawText(toPdfSafeText(CATEGORY_LABEL[category] ?? category), { x: MARGIN, y, size: 9, font: writer.regular, color: COLORS.ink });
      const barX = MARGIN + 150;
      const barWidth = CONTENT_WIDTH - 190;
      writer.page.drawRectangle({ x: barX, y: y - 1, width: barWidth, height: 8, color: COLORS.light });
      writer.page.drawRectangle({ x: barX, y: y - 1, width: Math.max(2, (barWidth * Math.min(Math.max(value, 0), 100)) / 100), height: 8, color: scoreColor(value) });
      writer.page.drawText(formatNumber(value, 0), { x: barX + barWidth + 10, y, size: 9, font: writer.bold, color: COLORS.ink });
      writer.y -= 20;
    }
    writer.space(6);
  }

  writer.space(14);
  writer.text("AD ACCOUNTS REVIEWED", { size: 8, font: writer.bold, color: COLORS.accent });
  writer.space(6);
  drawTable(
    writer,
    ["Account", "Platform", "Spend", "Key result", "Cost / result", "ROAS"],
    [0.26, 0.1, 0.14, 0.26, 0.12, 0.12],
    data.accounts.map((account) => [
      account.name,
      account.provider === "meta" ? "Meta" : "Google",
      formatMoney(account.spend, account.currency, 0),
      account.keyResult ?? `${formatNumber(account.conversions, 0)} conversions`,
      account.keyResult !== undefined ? formatMoney(account.costPerResult ?? null, account.currency) : formatMoney(ratio(account.spend, account.conversions), account.currency),
      account.keyResult !== undefined
        ? account.roas === null || account.roas === undefined ? "-" : `${formatMultiple(account.roas)}${account.roasLabel === "Purchase ROAS" ? " (purchase)" : ""}`
        : account.conversionValue > 0 ? formatMultiple(ratio(account.conversionValue, account.spend)) : "-",
    ]),
  );
}

function drawTiles(writer: Writer, tiles: Array<[string, string]>) {
  const columns = 4;
  const gap = 8;
  const width = (CONTENT_WIDTH - gap * (columns - 1)) / columns;
  const height = 48;
  for (let index = 0; index < tiles.length; index += columns) {
    writer.ensure(height + gap);
    tiles.slice(index, index + columns).forEach(([label, value], column) => {
      const x = MARGIN + column * (width + gap);
      writer.page.drawRectangle({ x, y: writer.y - height, width, height, color: COLORS.faint, borderColor: COLORS.light, borderWidth: 0.5 });
      writer.page.drawText(toPdfSafeText(label.toUpperCase()), { x: x + 10, y: writer.y - 16, size: 7, font: writer.bold, color: COLORS.slate });
      const fitted = fit(writer.bold, toPdfSafeText(value), 13, width - 20);
      writer.page.drawText(fitted.text, { x: x + 10, y: writer.y - 36, size: fitted.size, font: writer.bold, color: COLORS.ink });
    });
    writer.y -= height + gap;
  }
}

function fit(font: PDFFont, text: string, size: number, width: number) {
  let current = size;
  while (current > 6 && font.widthOfTextAtSize(text, current) > width) current -= 0.5;
  let value = text;
  while (value.length > 1 && font.widthOfTextAtSize(value, current) > width) value = `${value.slice(0, -2)}.`;
  return { text: value, size: current };
}

function drawTable(writer: Writer, headers: string[], fractions: number[], rows: string[][]) {
  const widths = fractions.map((fraction) => fraction * CONTENT_WIDTH);
  const rowHeight = 18;
  const drawHeader = () => {
    writer.ensure(rowHeight * 2);
    writer.page.drawRectangle({ x: MARGIN, y: writer.y - rowHeight, width: CONTENT_WIDTH, height: rowHeight, color: COLORS.ink });
    let x = MARGIN;
    headers.forEach((header, index) => {
      writer.page.drawText(header.toUpperCase(), { x: x + 6, y: writer.y - 12, size: 7, font: writer.bold, color: COLORS.white });
      x += widths[index];
    });
    writer.y -= rowHeight;
  };
  drawHeader();
  rows.forEach((row, rowIndex) => {
    if (writer.y - rowHeight < MARGIN + 24) {
      writer.newPage();
      drawHeader();
    }
    if (rowIndex % 2 === 1) {
      writer.page.drawRectangle({ x: MARGIN, y: writer.y - rowHeight, width: CONTENT_WIDTH, height: rowHeight, color: COLORS.faint });
    }
    let x = MARGIN;
    row.forEach((cell, index) => {
      const fitted = fit(writer.regular, toPdfSafeText(cell), 8, widths[index] - 12);
      writer.page.drawText(fitted.text, { x: x + 6, y: writer.y - 12, size: fitted.size, font: writer.regular, color: COLORS.ink });
      x += widths[index];
    });
    writer.y -= rowHeight;
  });
  if (rows.length === 0) writer.text("No data for this period.", { size: 9, color: COLORS.slate });
}

function drawFindings(writer: Writer) {
  const { data } = writer;
  writer.newPage();
  writer.heading("Findings and recommendations", "Audit detail");
  const findings = data.findings.filter((finding) => finding.status !== "dismissed");
  if (findings.length === 0) {
    writer.text("No issues were identified by the audit for this period.", { size: 10, color: COLORS.slate });
    return;
  }
  findings.forEach((finding, index) => {
    writer.ensure(90);
    const top = writer.y;
    let x = MARGIN;
    x += pill(writer, SEVERITY_LABEL[finding.severity], x, top - 10, COLORS[finding.severity]) + 6;
    const meta = [CATEGORY_LABEL[finding.category] ?? finding.category, finding.platform === "meta" ? "Meta Ads" : finding.platform === "google" ? "Google Ads" : null]
      .filter(Boolean)
      .join("  |  ");
    const metaText = [meta, finding.basis ? BASIS_LABEL[finding.basis] ?? finding.basis : null].filter(Boolean).join("  |  ");
    writer.page.drawText(toPdfSafeText(metaText), { x, y: top - 9.5, size: 8, font: writer.regular, color: COLORS.slate });
    if (finding.status === "resolved" || finding.status === "accepted") {
      const label = finding.status === "resolved" ? "RESOLVED" : "ACCEPTED";
      const width = writer.bold.widthOfTextAtSize(label, 7) + 10;
      pill(writer, label, PAGE.width - MARGIN - width, top - 10, COLORS.accent);
    }
    writer.y = top - 22;
    writer.text(`${index + 1}. ${finding.title}`, { size: 11.5, font: writer.bold, lineHeight: 15 });
    writer.space(2);
    writer.text(finding.description, { size: 9.5, color: COLORS.slate, lineHeight: 14 });
    writer.space(4);
    writer.text("Recommendation", { size: 8, font: writer.bold, color: COLORS.accent });
    writer.text(finding.recommendation, { size: 9.5, lineHeight: 14 });
    if (finding.estimatedImpact && finding.impactCurrency) {
      writer.space(2);
      writer.text(`${finding.estimateLabel ?? "Spend at risk (estimate)"}: ${formatMoney(finding.estimatedImpact, finding.impactCurrency, 0)}`, { size: 9, font: writer.bold, color: COLORS.high });
    }
    if (finding.evidence && finding.evidence.length > 0) {
      writer.space(2);
      for (const line of finding.evidence) writer.text(line, { size: 8, color: COLORS.slate, lineHeight: 11 });
    }
    if (finding.reviewerNote) {
      writer.space(2);
      writer.text(`PRISIM reviewer note: ${finding.reviewerNote}`, { size: 9, color: COLORS.ink, lineHeight: 13 });
    }
    writer.space(10);
    writer.ensure(12);
    writer.page.drawLine({ start: { x: MARGIN, y: writer.y + 4 }, end: { x: PAGE.width - MARGIN, y: writer.y + 4 }, thickness: 0.5, color: COLORS.light });
    writer.space(8);
  });
}

function drawCampaigns(writer: Writer) {
  const { data } = writer;
  writer.newPage();
  writer.heading("Campaign performance", "Appendix");
  writer.text("Top campaigns by spend in the audit period.", { size: 9, color: COLORS.slate });
  writer.space(8);
  const rows = [...data.campaigns]
    .sort((a, b) => b.spend - a.spend)
    .slice(0, 25)
    .map((campaign) => {
      // Platform-specific values (Meta: link CTR, result of its objective, purchase ROAS for sales only).
      const unavailable = campaign.available === false;
      const shown = (value: number | null | undefined, format: (n: number) => string) => (value === null || value === undefined ? (unavailable ? "Unavailable" : "-") : format(value));
      return [
        campaign.name,
        campaign.provider === "meta" ? "Meta" : "Google",
        formatMoney(campaign.spend, campaign.currency, 0),
        formatNumber(campaign.impressions),
        campaign.ctrLabel ? shown(campaign.ctr, (n) => formatPercent(n)) : formatPercent(ratio(campaign.clicks, campaign.impressions)),
        campaign.resultText ?? `${formatNumber(campaign.conversions, 0)} conv.`,
        campaign.resultText !== undefined ? shown(campaign.costPerResult, (n) => formatMoney(n, campaign.currency)) : formatMoney(ratio(campaign.spend, campaign.conversions), campaign.currency),
        campaign.resultText !== undefined
          ? campaign.roasLabel ? shown(campaign.roas, (n) => formatMultiple(n)) : "-"
          : campaign.conversionValue > 0 ? formatMultiple(ratio(campaign.conversionValue, campaign.spend)) : "-",
      ];
    });
  drawTable(writer, ["Campaign", "Platform", "Spend", "Impr.", "CTR*", "Result", "Cost / result", "ROAS"], [0.25, 0.08, 0.12, 0.1, 0.08, 0.16, 0.12, 0.09], rows);
  writer.space(4);
  writer.text("* CTR is clicks / impressions for Google and link clicks / impressions for Meta. Meta results follow each campaign's objective; ROAS for Meta is purchase ROAS on sales campaigns only.", { size: 7.5, color: COLORS.slate, lineHeight: 10 });

  writer.space(24);
  writer.text("METHODOLOGY", { size: 8, font: writer.bold, color: COLORS.accent });
  writer.space(4);
  writer.text(
    "Figures come from the Meta Marketing API and Google Ads API, synchronized at campaign and day level. " +
      "Conversions and conversion value are reported as attributed by each platform and are not de-duplicated across platforms. " +
      (data.scoringMethod ??
        "Scores start at 100 per area and are reduced by each finding according to its severity and the share of spend it affects.") +
      " Estimates are not confirmed losses or savings. Findings were reviewed by PRISIM before publication.",
    { size: 8.5, color: COLORS.slate, lineHeight: 12.5 },
  );
  if (data.limitations && data.limitations.length > 0) {
    writer.space(10);
    writer.text("LIMITATIONS AND UNAVAILABLE DATA", { size: 8, font: writer.bold, color: COLORS.accent });
    writer.space(4);
    for (const item of data.limitations) writer.text(`- ${item}`, { size: 8.5, color: COLORS.slate, lineHeight: 12 });
  }
}

function decorate(writer: Writer) {
  const total = writer.pages.length;
  writer.pages.forEach((page, index) => {
    if (index > 0) {
      const label = `Page ${index + 1} of ${total}`;
      page.drawText(label, {
        x: PAGE.width - MARGIN - writer.regular.widthOfTextAtSize(label, 8),
        y: 26,
        size: 8,
        font: writer.regular,
        color: COLORS.slate,
      });
      page.drawText("PRISIM Advertising Audit - Confidential", { x: MARGIN, y: 26, size: 8, font: writer.regular, color: COLORS.slate });
    }
    if (writer.data.synthetic) {
      page.drawText("SYNTHETIC DEMO DATA - NOT REAL CLIENT RESULTS", {
        x: 92,
        y: 210,
        size: 26,
        font: writer.bold,
        color: COLORS.critical,
        opacity: 0.16,
        rotate: degrees(45),
      });
    }
  });
}

/** Findings per severity as shown on the cover. Dismissed findings are not in the report, so they are not counted. */
export function severityCounts(findings: Array<{ severity: string; status: string }>): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const finding of findings) {
    if (finding.status === "dismissed") continue;
    counts[finding.severity] = (counts[finding.severity] ?? 0) + 1;
  }
  return counts;
}

export async function buildAuditReportPdf(data: ReportData): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle(toPdfSafeText(`${data.tenantName} - ${data.title}`));
  doc.setAuthor("PRISIM");
  doc.setSubject(data.synthetic ? "Synthetic demo advertising audit (not real data)" : "Advertising audit report");
  doc.setCreator("PRISIM Client Audit Portal");
  doc.setProducer("PRISIM Client Audit Portal");
  doc.setCreationDate(new Date(data.generatedAt));
  const regular = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  const writer = new Writer(doc, regular, bold, data);
  drawCover(writer);
  drawSummary(writer);
  drawFindings(writer);
  drawCampaigns(writer);
  decorate(writer);
  return doc.save();
}
