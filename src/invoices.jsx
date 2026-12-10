import React, { useState, useEffect, useMemo, useCallback, useRef } from "react";
import { EyeViewIcon, DownloadIcon, PrinterIcon } from "./ui-icons.jsx";

const DEFAULT_INVOICE_DEFAULTS = {
  senderName: "Nik van der Wel | Penningmeester",
  senderAddress: "Arckelweg 20 B",
  senderPostalCity: "2685 SM Poeldijk",
  senderIban: "NL11 RABO 0142 2136 91",
  senderAccountHolder: "Tennis Vereniging Verburch",
  senderEmail: "Penningmeester@verburchtennis.nl",
  vatNotice: "Btw niet van toepassing",
  paymentInstructions:
    "Wij verzoeken u vriendelijk het totaalbedrag per omgaande over te maken op rekeningnummer {iban} t.n.v. {holder} onder vermelding van het factuurnummer.",
  defaultPaymentLink: "",
  logoUrl: "",
  sponsorLogoUrl: "",
  sponsorLabel: "Parksponsor",
  presetLines: [
    { id: "preset-zaalhuur", subject: "Zaalhuur", quantity: 1, total: 0 },
    { id: "preset-consumpties", subject: "Consumpties", quantity: 1, total: 0 },
    { id: "preset-bardienst", subject: "Vergoeding Bardienst", quantity: 1, total: 0 }
  ]
};

function normalizeLineItem(line, idx = 0) {
  const qty = Math.max(0, Number(line?.quantity ?? line?.aantal ?? 1) || 0);
  const total = Number(line?.total ?? line?.totaalprijs ?? 0) || 0;
  return {
    id: line?.id || `line-${Date.now()}-${idx}`,
    subject: String(line?.subject ?? line?.onderwerp ?? ""),
    quantity: qty,
    total
  };
}

function formatEditableAmount(num) {
  const n = Math.round((Number(num) || 0) * 100) / 100;
  if (n === 0) return "0";
  return Number.isInteger(n) ? String(n) : n.toFixed(2).replace(".", ",");
}

function formatEditableQuantity(num) {
  const n = Math.max(0, Number(num) || 0);
  return String(n).replace(".", ",");
}

function parseDecimalInput(rawVal, { allowNegative = true } = {}) {
  if (rawVal === null || rawVal === undefined) {
    return { text: "", num: 0 };
  }
  let str = String(rawVal).replace(/\s+/g, "").replace(/^(?:EUR|€)/i, "");

  if (/^-?\d{1,3}(\.\d{3})+(,\d*)?$/.test(str)) {
    str = str.replace(/\./g, "");
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d*)?$/.test(str)) {
    str = str.replace(/,/g, "").replace(".", ",");
  }

  const hasMinus = allowNegative && str.startsWith("-");
  const cleaned = str.replace(/[^0-9.,]/g, "");

  let intPart = "";
  let decPart = null;
  for (const ch of cleaned) {
    if (ch === "." || ch === ",") {
      if (decPart === null) {
        decPart = "";
      }
    } else if (decPart !== null) {
      decPart += ch;
    } else {
      intPart += ch;
    }
  }

  if (!intPart && decPart !== null) {
    intPart = "0";
  }

  const sign = hasMinus ? "-" : "";
  if (!intPart && decPart === null) {
    return { text: sign, num: 0 };
  }

  const display =
    decPart !== null ? `${sign}${intPart},${decPart}` : `${sign}${intPart}`;
  const normalizedForParse =
    decPart !== null ? `${sign}${intPart}.${decPart}` : `${sign}${intPart}`;
  const parsed = Number(normalizedForParse);
  const num = Number.isFinite(parsed) ? parsed : 0;

  return {
    text: display,
    num: allowNegative ? num : Math.max(0, num)
  };
}

function toDraftLineItem(line, idx = 0) {
  const norm = normalizeLineItem(line, idx);
  return {
    ...norm,
    quantityInput: formatEditableQuantity(norm.quantity),
    totalInput: formatEditableAmount(norm.total)
  };
}

function normalizeInvoiceDefaults(raw) {
  const base = raw && typeof raw === "object" ? raw : {};
  const rawLines =
    base.presetLinesCustomized === true && Array.isArray(base.presetLines)
      ? base.presetLines
      : [];
  return {
    senderName:
      typeof base.senderName === "string" && base.senderName.trim()
        ? base.senderName
        : DEFAULT_INVOICE_DEFAULTS.senderName,
    senderAddress:
      typeof base.senderAddress === "string" && base.senderAddress.trim()
        ? base.senderAddress
        : DEFAULT_INVOICE_DEFAULTS.senderAddress,
    senderPostalCity:
      typeof base.senderPostalCity === "string" && base.senderPostalCity.trim()
        ? base.senderPostalCity
        : DEFAULT_INVOICE_DEFAULTS.senderPostalCity,
    senderIban:
      typeof base.senderIban === "string" && base.senderIban.trim()
        ? base.senderIban
        : DEFAULT_INVOICE_DEFAULTS.senderIban,
    senderAccountHolder:
      typeof base.senderAccountHolder === "string" && base.senderAccountHolder.trim()
        ? base.senderAccountHolder
        : DEFAULT_INVOICE_DEFAULTS.senderAccountHolder,
    senderEmail:
      typeof base.senderEmail === "string" && base.senderEmail.trim()
        ? base.senderEmail
        : DEFAULT_INVOICE_DEFAULTS.senderEmail,
    vatNotice:
      typeof base.vatNotice === "string" && base.vatNotice.trim()
        ? base.vatNotice
        : DEFAULT_INVOICE_DEFAULTS.vatNotice,
    paymentInstructions:
      typeof base.paymentInstructions === "string" && base.paymentInstructions.trim()
        ? base.paymentInstructions
        : DEFAULT_INVOICE_DEFAULTS.paymentInstructions,
    defaultPaymentLink:
      typeof base.defaultPaymentLink === "string" ? base.defaultPaymentLink : "",
    logoUrl: typeof base.logoUrl === "string" ? base.logoUrl : "",
    sponsorLogoUrl:
      typeof base.sponsorLogoUrl === "string" ? base.sponsorLogoUrl : "",
    sponsorLabel:
      typeof base.sponsorLabel === "string" && base.sponsorLabel.trim()
        ? base.sponsorLabel
        : DEFAULT_INVOICE_DEFAULTS.sponsorLabel,
    presetLinesCustomized: Boolean(base.presetLinesCustomized),
    presetLines: (rawLines.length > 0 ? rawLines : DEFAULT_INVOICE_DEFAULTS.presetLines).map(
      (l, idx) => normalizeLineItem(l, idx)
    )
  };
}

function calculateInvoiceTotal(lines = []) {
  return lines.reduce((sum, item) => sum + (Number(item.total) || 0), 0);
}

function formatDutchAmount(amount) {
  const num = Number(amount) || 0;
  return num.toLocaleString("nl-NL", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
}

function formatEuro(amount) {
  return "EUR " + formatDutchAmount(amount);
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return "";
  const parts = String(dateStr).trim().split("-");
  if (parts.length === 3 && parts[0].length === 4) {
    return `${parts[2]}-${parts[1]}-${parts[0]}`;
  }
  return dateStr;
}

function addOneMonthStr(dateStr) {
  if (!dateStr) return "";
  const parts = String(dateStr).trim().split("-");
  if (parts.length !== 3) return "";
  const year = Number(parts[0]);
  const monthIndex = Number(parts[1]) - 1;
  const day = Number(parts[2]);
  if (!year || Number.isNaN(monthIndex) || !day) return "";
  const targetMonthLastDay = new Date(year, monthIndex + 2, 0).getDate();
  const clampedDay = Math.min(day, targetMonthLastDay);
  const next = new Date(year, monthIndex + 1, clampedDay);
  const y = next.getFullYear();
  const m = String(next.getMonth() + 1).padStart(2, "0");
  const d = String(next.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function getNextInvoiceNumber(invoices = [], issueDate = "") {
  let targetYear = 2027;
  if (issueDate) {
    const parts = String(issueDate).split("-");
    if (parts[0] && parts[0].length === 4) {
      targetYear = Number(parts[0]);
    }
  }
  if (targetYear < 2027) {
    const has2027 = invoices.some((inv) =>
      /^2027-V\d+$/i.test(String(inv.invoiceNumber || "").trim())
    );
    if (
      has2027 ||
      !invoices.some((inv) => /^\d{4}-V\d+$/i.test(String(inv.invoiceNumber || "").trim()))
    ) {
      targetYear = 2027;
    }
  }

  let maxSeq = 0;
  invoices.forEach((inv) => {
    const num = String(inv?.invoiceNumber || "").trim();
    const match = num.match(/^(\d{4})-V(\d+)$/i);
    if (match) {
      const yr = Number(match[1]);
      const seq = Number(match[2]);
      if (yr === targetYear && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  });

  const nextSeq = maxSeq + 1;
  const padded = String(nextSeq).padStart(3, "0");
  return `${targetYear}-V${padded}`;
}

function resizeImageToDataUrl(file, maxDim, callback) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      let width = img.width;
      let height = img.height;
      if (width > maxDim || height > maxDim) {
        if (width > height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(img, 0, 0, width, height);
      callback(canvas.toDataURL("image/png"));
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

function getInvoiceStatusBadgeClass(status, { darkToolbar = false } = {}) {
  const normalized = String(status || "open").toLowerCase();
  if (normalized === "betaald") {
    return darkToolbar
      ? "bg-emerald-950/90 text-emerald-300 ring-1 ring-emerald-800/60"
      : "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300";
  }
  if (normalized === "verzonden") {
    return darkToolbar
      ? "bg-slate-800 text-slate-300"
      : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200";
  }
  return darkToolbar
    ? "bg-amber-950/90 text-amber-300 ring-1 ring-amber-800/60"
    : "bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300";
}

function formatInvoiceStatusLabel(status) {
  const normalized = String(status || "open").toLowerCase();
  if (normalized === "betaald") return "Betaald";
  if (normalized === "verzonden") return "Verzonden";
  return "Open";
}

function getBarDutyBadgeClass(status) {
  if (status === "nvt" || status === "uitbetaald") {
    return "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-300";
  }
  return "bg-amber-100 text-amber-800 dark:bg-amber-950/80 dark:text-amber-300";
}

function formatBarDutyLabel(status) {
  if (status === "nvt") return "Nvt";
  if (status === "uitbetaald") return "Uitbetaald";
  return "Open";
}

function buildEmptyDraft(todayStr, defaults, invoices = []) {
  const norm = normalizeInvoiceDefaults(defaults);
  const initialLines =
    norm.presetLines.length > 0
      ? norm.presetLines.map((l, idx) =>
          toDraftLineItem(
            {
              ...l,
              id: `inv-line-${Date.now()}-${idx}`
            },
            idx
          )
        )
      : [
          toDraftLineItem({ subject: "Zaalhuur", quantity: 1, total: 0 }, 0),
          toDraftLineItem({ subject: "Consumpties", quantity: 1, total: 0 }, 1),
          toDraftLineItem({ subject: "Vergoeding Bardienst", quantity: 1, total: 0 }, 2)
        ];

  return {
    id: null,
    invoiceNumber: getNextInvoiceNumber(invoices, todayStr),
    subject: "",
    clientName: "",
    clientAddress: "",
    clientPostalCity: "",
    clientEmail: "",
    issueDate: todayStr,
    dueDate: addOneMonthStr(todayStr),
    status: "open",
    barDutyStatus: "open",
    paymentLink: norm.defaultPaymentLink || "",
    notes: "",
    lines: initialLines
  };
}

function FocusFlowInvoicesSection({
  invoices = [],
  invoiceDefaults = DEFAULT_INVOICE_DEFAULTS,
  todayStr,
  accent,
  onSaveInvoice,
  onDeleteInvoice,
  onUpdateInvoiceQuick,
  onSaveDefaults,
  onShowToast
}) {

  const normalizedDefaults = useMemo(
    () => normalizeInvoiceDefaults(invoiceDefaults),
    [invoiceDefaults]
  );

  const [editorOpen, setEditorOpen] = useState(false);
  const [isNewInvoice, setIsNewInvoice] = useState(true);
  const [draft, setDraft] = useState(() =>
    buildEmptyDraft(todayStr, normalizedDefaults, invoices)
  );

  const [defaultsModalOpen, setDefaultsModalOpen] = useState(false);
  const [defaultsDraft, setDefaultsDraft] = useState(() => normalizedDefaults);

  const [previewModalOpen, setPreviewModalOpen] = useState(false);
  const [previewInvoice, setPreviewInvoice] = useState(null);
  const invoicePointerRef = useRef(null);
  const invoiceLastTapRef = useRef(null);
  const invoiceLastDoubleTapAtRef = useRef(0);

  const closeEditorWithoutSave = useCallback(() => {
    setEditorOpen(false);
  }, []);

  const closeDefaultsWithoutSave = useCallback(() => {
    setDefaultsModalOpen(false);
  }, []);

  const closePreviewModal = useCallback(() => {
    setPreviewModalOpen(false);
    setPreviewInvoice(null);
  }, []);

  useEffect(() => {
    if (!editorOpen && !defaultsModalOpen && !previewModalOpen) return;
    function onKeyDown(e) {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      if (previewModalOpen) {
        closePreviewModal();
      } else if (defaultsModalOpen) {
        closeDefaultsWithoutSave();
      } else if (editorOpen) {
        closeEditorWithoutSave();
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    editorOpen,
    defaultsModalOpen,
    previewModalOpen,
    closeEditorWithoutSave,
    closeDefaultsWithoutSave,
    closePreviewModal
  ]);

  function openNewInvoiceModal() {
    setDraft(buildEmptyDraft(todayStr, normalizedDefaults, invoices));
    setIsNewInvoice(true);
    setEditorOpen(true);
  }

  function openEditInvoiceModal(inv) {
    setDraft({
      ...inv,
      subject: inv.subject || "",
      clientAddress: inv.clientAddress || "",
      clientPostalCity: inv.clientPostalCity || "",
      clientEmail: inv.clientEmail || "",
      dueDate: inv.dueDate || addOneMonthStr(inv.issueDate || todayStr),
      lines:
        Array.isArray(inv.lines) && inv.lines.length > 0
          ? inv.lines.map((l, idx) => toDraftLineItem(l, idx))
          : [toDraftLineItem({}, 0)],
      barDutyStatus: inv.barDutyStatus || "open",
      paymentLink: inv.paymentLink || ""
    });
    setIsNewInvoice(false);
    setEditorOpen(true);
  }

  function openPreviewModal(inv) {
    setPreviewInvoice(inv);
    setPreviewModalOpen(true);
  }

  function isInteractiveInvoiceChild(e) {
    const el = e.target && e.target.nodeType === 1 ? e.target : e.target?.parentElement;
    return Boolean(el && el.closest("button, a, input, select, textarea, label"));
  }

  function handleInvoiceCardPointerDown(e, inv) {
    if (e.pointerType !== "touch" && e.pointerType !== "pen") {
      invoicePointerRef.current = null;
      return;
    }
    if (isInteractiveInvoiceChild(e)) {
      invoicePointerRef.current = null;
      invoiceLastTapRef.current = null;
      return;
    }
    invoicePointerRef.current = {
      id: inv.id,
      type: e.pointerType,
      x: e.clientX,
      y: e.clientY,
      scrollY: window.scrollY || 0,
      time: Date.now()
    };
  }

  function handleInvoiceCardClick(e, inv) {
    if (isInteractiveInvoiceChild(e)) {
      invoiceLastTapRef.current = null;
      return;
    }
    const p = invoicePointerRef.current;
    invoicePointerRef.current = null;
    if (!p || p.id !== inv.id || (p.type !== "touch" && p.type !== "pen")) return;
    const now = Date.now();
    const curScrollY = window.scrollY || 0;
    if (
      now - p.time > 450 ||
      Math.abs(curScrollY - p.scrollY) > 10 ||
      Math.hypot(e.clientX - p.x, e.clientY - p.y) > 24
    ) {
      invoiceLastTapRef.current = null;
      return;
    }
    const prev = invoiceLastTapRef.current;
    if (
      prev &&
      prev.id === inv.id &&
      now - prev.time <= 380 &&
      Math.abs(curScrollY - prev.scrollY) <= 14 &&
      Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= 48
    ) {
      invoiceLastTapRef.current = null;
      invoiceLastDoubleTapAtRef.current = now;
      window.getSelection?.()?.removeAllRanges?.();
      openPreviewModal(inv);
      return;
    }
    invoiceLastTapRef.current = {
      id: inv.id,
      x: e.clientX,
      y: e.clientY,
      scrollY: curScrollY,
      time: now
    };
  }

  function handleInvoiceCardDoubleClick(e, inv) {
    if (Date.now() - invoiceLastDoubleTapAtRef.current < 500) return;
    if (isInteractiveInvoiceChild(e)) return;
    window.getSelection?.()?.removeAllRanges?.();
    openPreviewModal(inv);
  }

  function openDefaultsModal() {
    setDefaultsDraft(normalizeInvoiceDefaults(normalizedDefaults));
    setDefaultsModalOpen(true);
  }

  function handleRegenerateInvoiceNumber() {
    const nextNum = getNextInvoiceNumber(invoices, draft.issueDate || todayStr);
    setDraft((prev) => ({ ...prev, invoiceNumber: nextNum }));
    onShowToast?.(`Factuurnummer gegenereerd: ${nextNum}`);
  }

  function handleLineChange(lineId, field, rawVal) {
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => {
        if (line.id !== lineId) return line;
        if (field === "quantity") {
          const parsed = parseDecimalInput(rawVal, { allowNegative: false });
          return {
            ...line,
            quantity: parsed.num,
            quantityInput: parsed.text
          };
        }
        if (field === "total") {
          const parsed = parseDecimalInput(rawVal, { allowNegative: true });
          return {
            ...line,
            total: parsed.num,
            totalInput: parsed.text
          };
        }
        return { ...line, [field]: rawVal };
      })
    }));
  }

  function handleLineBlur(lineId, field) {
    setDraft((prev) => ({
      ...prev,
      lines: prev.lines.map((line) => {
        if (line.id !== lineId) return line;
        if (field === "quantity") {
          const qty = Math.max(0, Number(line.quantity) || 0);
          return {
            ...line,
            quantity: qty,
            quantityInput: formatEditableQuantity(qty)
          };
        }
        if (field === "total") {
          const roundedTotal = Math.round((Number(line.total) || 0) * 100) / 100;
          return {
            ...line,
            total: roundedTotal,
            totalInput: formatEditableAmount(roundedTotal)
          };
        }
        return line;
      })
    }));
  }

  function handleAddDraftLine() {
    setDraft((prev) => ({
      ...prev,
      lines: [
        ...prev.lines,
        toDraftLineItem({ subject: "", quantity: 1, total: 0 }, prev.lines.length)
      ]
    }));
  }

  function handleRemoveDraftLine(lineId) {
    setDraft((prev) => {
      if (prev.lines.length <= 1) return prev;
      return {
        ...prev,
        lines: prev.lines.filter((l) => l.id !== lineId)
      };
    });
  }

  function handleSubmitInvoice(e) {
    e.preventDefault();
    const cleanLines = (draft.lines || []).map((l, idx) =>
      normalizeLineItem(
        {
          ...l,
          total: Math.round((Number(l.total) || 0) * 100) / 100
        },
        idx
      )
    );
    const totalAmount = calculateInvoiceTotal(cleanLines);
    const nowIso = new Date().toISOString();
    const record = {
      ...draft,
      lines: cleanLines,
      id: draft.id || `inv-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      invoiceNumber: (draft.invoiceNumber || "").trim() || getNextInvoiceNumber(invoices, draft.issueDate),
      subject: (draft.subject || "").trim(),
      clientName: (draft.clientName || "").trim(),
      clientAddress: (draft.clientAddress || "").trim(),
      clientPostalCity: (draft.clientPostalCity || "").trim(),
      clientEmail: (draft.clientEmail || "").trim(),
      dueDate: draft.dueDate || addOneMonthStr(draft.issueDate || todayStr),
      totalAmount,
      updatedAt: nowIso,
      createdAt: draft.createdAt || nowIso
    };
    onSaveInvoice?.(record, isNewInvoice);
    setEditorOpen(false);
  }

  function handleCopyPaymentLink(link) {
    if (!link) return;
    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(link)
        .then(() => onShowToast?.("Betaallink gekopieerd"))
        .catch(() => copyPaymentLinkFallback(link));
    } else {
      copyPaymentLinkFallback(link);
    }
  }

  function copyPaymentLinkFallback(link) {
    try {
      const temp = document.createElement("textarea");
      temp.value = link;
      temp.setAttribute("readonly", "");
      temp.style.position = "absolute";
      temp.style.left = "-9999px";
      document.body.appendChild(temp);
      temp.select();
      document.execCommand("copy");
      document.body.removeChild(temp);
      onShowToast?.("Betaallink gekopieerd");
    } catch {
      onShowToast?.("Kon betaallink niet kopiëren");
    }
  }

  function handleSaveDefaultsForm(e) {
    e.preventDefault();
    onSaveDefaults?.(normalizeInvoiceDefaults(defaultsDraft));
    setDefaultsModalOpen(false);
  }

  function handleDownloadPdf() {
    const sheet = document.getElementById("invoice-print-area");
    if (!sheet) {
      handlePrintInvoice();
      return;
    }
    const invNum = (previewInvoice?.invoiceNumber || "factuur").replace(/[^a-zA-Z0-9_-]/g, "_");
    const filename = `Factuur_${invNum}.pdf`;

    if (window.html2pdf) {
      onShowToast?.("PDF wordt aangemaakt...");
      const opt = {
        margin: 0,
        filename,
        image: { type: "jpeg", quality: 0.98 },
        html2canvas: {
          scale: 2,
          useCORS: true,
          letterRendering: true,
          logging: false,
          scrollY: 0
        },
        jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
        pagebreak: { mode: ["avoid-all", "css", "legacy"] }
      };

      window
        .html2pdf()
        .set(opt)
        .from(sheet)
        .save()
        .then(() => {
          onShowToast?.(`Factuur ${previewInvoice?.invoiceNumber} gedownload`);
        })
        .catch((err) => {
          console.error("PDF genereren mislukt:", err);
          onShowToast?.("Download mislukt, printvenster wordt geopend...");
          handlePrintInvoice();
        });
    } else {
      onShowToast?.("Printvenster wordt geopend...");
      handlePrintInvoice();
    }
  }

  function handlePrintInvoice() {
    const prevTitle = document.title;
    const invNum = previewInvoice?.invoiceNumber || "Factuur";
    document.title = invNum;
    window.print();
    setTimeout(() => {
      document.title = prevTitle;
    }, 1000);
  }

  const draftTotal = useMemo(() => calculateInvoiceTotal(draft.lines), [draft.lines]);

  const unpaidCount = useMemo(
    () => invoices.filter((inv) => inv.status !== "betaald").length,
    [invoices]
  );
  const overdueCount = useMemo(
    () =>
      invoices.filter((inv) => {
        if (inv.status === "betaald") return false;
        const due = inv.dueDate || addOneMonthStr(inv.issueDate || todayStr);
        return Boolean(due && due < todayStr);
      }).length,
    [invoices, todayStr]
  );
  const openBarDutyCount = useMemo(
    () =>
      invoices.filter((inv) => {
        const s = inv.barDutyStatus || "open";
        return s !== "nvt" && s !== "uitbetaald";
      }).length,
    [invoices]
  );

  return (
    <section className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
        <div className="min-w-0">
          <h2 className="text-lg font-bold">Facturen</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Afzender: {normalizedDefaults.senderName} • {invoices.length} facturen totaal
          </p>
        </div>

        <div className="flex max-w-full flex-wrap items-center gap-3">
          <div className="flex max-w-full flex-wrap items-center justify-around gap-3 sm:gap-4 rounded-xl border border-slate-200/80 bg-slate-50 px-3.5 py-2 sm:px-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="text-center">
              <div
                className={`text-2xl font-extrabold leading-none tabular-nums ${
                  overdueCount > 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-slate-900 dark:text-slate-100"
                }`}
              >
                {overdueCount}
              </div>
              <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Verlopen
              </div>
            </div>
            <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
            <div className="text-center">
              <div className="text-2xl font-extrabold leading-none tabular-nums text-slate-900 dark:text-slate-100">
                {unpaidCount}
              </div>
              <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Nog niet betaald
              </div>
            </div>
            <div className="h-8 w-px bg-slate-200 dark:bg-slate-800" aria-hidden="true" />
            <div className="text-center">
              <div
                className={`text-2xl font-extrabold leading-none tabular-nums ${
                  openBarDutyCount > 0
                    ? "text-orange-600 dark:text-orange-400"
                    : "text-slate-900 dark:text-slate-100"
                }`}
              >
                {openBarDutyCount}
              </div>
              <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                Bardienst open
              </div>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openDefaultsModal}
            className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            Standaardinstellingen
          </button>
          <button
            type="button"
            onClick={openNewInvoiceModal}
            className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${accent?.primaryBtn || "bg-orange-600 text-white"}`}
          >
            + Nieuwe factuur
          </button>
        </div>
      </div>

      {invoices.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-slate-800 dark:bg-slate-900">
          Nog geen facturen aangemaakt. Klik op &ldquo;+ Nieuwe factuur&rdquo; om te beginnen.
        </div>
      ) : (
        <div className="space-y-3">
          {invoices.map((inv) => {
            const total =
              typeof inv.totalAmount === "number"
                ? inv.totalAmount
                : calculateInvoiceTotal(inv.lines || []);
            const barStatus = inv.barDutyStatus || "open";
            const effectiveDueDate = inv.dueDate || addOneMonthStr(inv.issueDate || todayStr);
            const isOverdue =
              inv.status !== "betaald" && Boolean(effectiveDueDate && effectiveDueDate < todayStr);
            return (
              <div
                key={inv.id}
                onPointerDown={(e) => handleInvoiceCardPointerDown(e, inv)}
                onClick={(e) => handleInvoiceCardClick(e, inv)}
                onDoubleClick={(e) => handleInvoiceCardDoubleClick(e, inv)}
                className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-slate-100">
                        {inv.invoiceNumber}
                      </span>
                      {inv.clientName && (
                        <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                          • {inv.clientName}
                        </span>
                      )}
                      {inv.subject && (
                        <span className="text-xs text-slate-500 dark:text-slate-400">
                          ({inv.subject})
                        </span>
                      )}
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${getInvoiceStatusBadgeClass(
                          inv.status
                        )}`}
                      >
                        {formatInvoiceStatusLabel(inv.status)}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${getBarDutyBadgeClass(
                          barStatus
                        )}`}
                      >
                        Bardienst: {formatBarDutyLabel(barStatus)}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Datum: {formatDisplayDate(inv.issueDate || todayStr)}
                      {effectiveDueDate && (
                        <>
                          {" "}•{" "}
                          <span
                            className={
                              isOverdue
                                ? "font-semibold text-rose-600 dark:text-rose-400"
                                : undefined
                            }
                          >
                            Vervalt: {formatDisplayDate(effectiveDueDate)}
                            {isOverdue ? " (verlopen)" : ""}
                          </span>
                        </>
                      )}{" "}
                      • Totaal:{" "}
                      <strong className="text-slate-900 dark:text-slate-100">
                        {formatEuro(total)}
                      </strong>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      value={barStatus}
                      aria-label="Bardienststatus"
                      onChange={(e) =>
                        onUpdateInvoiceQuick?.(inv.id, { barDutyStatus: e.target.value })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="open">Bardienst: Open</option>
                      <option value="nvt">Bardienst: Nvt</option>
                      <option value="uitbetaald">Bardienst: Uitbetaald</option>
                    </select>

                    <select
                      value={inv.status || "open"}
                      aria-label="Factuurstatus"
                      onChange={(e) =>
                        onUpdateInvoiceQuick?.(inv.id, { status: e.target.value })
                      }
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs dark:border-slate-700 dark:bg-slate-950"
                    >
                      <option value="open">Open</option>
                      <option value="verzonden">Verzonden</option>
                      <option value="betaald">Betaald</option>
                    </select>

                    <button
                      type="button"
                      onClick={() => openPreviewModal(inv)}
                      className="flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                    >
                      {EyeViewIcon && <EyeViewIcon className="h-3.5 w-3.5 text-slate-500" />}
                      <span>Bekijken</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => openEditInvoiceModal(inv)}
                      className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
                    >
                      Bewerken
                    </button>

                    <button
                      type="button"
                      onClick={() => onDeleteInvoice?.(inv.id)}
                      className="rounded-lg px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/50"
                    >
                      Verwijderen
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Factuur Bewerken / Nieuwe factuur modal */}
      {editorOpen && (
        <div
          onClick={closeEditorWithoutSave}
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSubmitInvoice}
            className="flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-center justify-between border-b border-slate-100 px-6 py-4 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                {isNewInvoice ? "Nieuwe factuur" : `Factuur ${draft.invoiceNumber} bewerken`}
              </h3>
              <button
                type="button"
                onClick={closeEditorWithoutSave}
                className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Factuurnummer
                    </label>
                    <button
                      type="button"
                      onClick={handleRegenerateInvoiceNumber}
                      className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Genereer volgend nummer
                    </button>
                  </div>
                  <input
                    type="text"
                    value={draft.invoiceNumber}
                    onChange={(e) => setDraft({ ...draft, invoiceNumber: e.target.value })}
                    placeholder="bijv. 2027-V001"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950 font-medium"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Onderwerp factuur
                  </label>
                  <input
                    type="text"
                    value={draft.subject || ""}
                    onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                    placeholder="bijv. Gebruik clubhuis 24 okt"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              {/* Klant- en ontvangergegevens */}
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 space-y-3 bg-slate-50/50 dark:bg-slate-950/40">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Gegevens ontvanger
                </span>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Naam klant / lid
                    </label>
                    <input
                      type="text"
                      value={draft.clientName || ""}
                      onChange={(e) => setDraft({ ...draft, clientName: e.target.value })}
                      placeholder="bijv. Cocky Kester"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                      required
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      E-mailadres (optioneel)
                    </label>
                    <input
                      type="email"
                      value={draft.clientEmail || ""}
                      onChange={(e) => setDraft({ ...draft, clientEmail: e.target.value })}
                      placeholder="klant@voorbeeld.nl"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Adres (optioneel)
                    </label>
                    <input
                      type="text"
                      value={draft.clientAddress || ""}
                      onChange={(e) => setDraft({ ...draft, clientAddress: e.target.value })}
                      placeholder="Straat en huisnummer"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                      Postcode en woonplaats (optioneel)
                    </label>
                    <input
                      type="text"
                      value={draft.clientPostalCity || ""}
                      onChange={(e) =>
                        setDraft({ ...draft, clientPostalCity: e.target.value })
                      }
                      placeholder="bijv. 2685 SM Poeldijk"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Factuurdatum
                  </label>
                  <input
                    type="date"
                    value={draft.issueDate || todayStr}
                    onChange={(e) => {
                      const nextIssueDate = e.target.value;
                      const prevDefaultDue = addOneMonthStr(draft.issueDate || todayStr);
                      const shouldAutoUpdateDue =
                        !draft.dueDate || draft.dueDate === prevDefaultDue;
                      setDraft({
                        ...draft,
                        issueDate: nextIssueDate,
                        dueDate: shouldAutoUpdateDue
                          ? addOneMonthStr(nextIssueDate)
                          : draft.dueDate
                      });
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Verloopdatum
                  </label>
                  <input
                    type="date"
                    value={draft.dueDate || addOneMonthStr(draft.issueDate || todayStr)}
                    onChange={(e) => setDraft({ ...draft, dueDate: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Status
                  </label>
                  <select
                    value={draft.status || "open"}
                    onChange={(e) => setDraft({ ...draft, status: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="open">Open</option>
                    <option value="verzonden">Verzonden</option>
                    <option value="betaald">Betaald</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Bardienststatus
                  </label>
                  <select
                    value={draft.barDutyStatus || "open"}
                    onChange={(e) => setDraft({ ...draft, barDutyStatus: e.target.value })}
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  >
                    <option value="open">Open</option>
                    <option value="nvt">Nvt</option>
                    <option value="uitbetaald">Uitbetaald</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Factuurregels
                  </span>
                  <button
                    type="button"
                    onClick={handleAddDraftLine}
                    className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-medium hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700"
                  >
                    + Regel toevoegen
                  </button>
                </div>

                <div className="space-y-2">
                  {draft.lines.map((line) => (
                    <div key={line.id} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={line.subject}
                        onChange={(e) => handleLineChange(line.id, "subject", e.target.value)}
                        placeholder="Omschrijving (bijv. Zaalhuur)"
                        className="col-span-6 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.quantityInput ?? formatEditableQuantity(line.quantity)}
                        onFocus={(e) => {
                          if (e.target.value === "0") e.target.select();
                        }}
                        onChange={(e) => handleLineChange(line.id, "quantity", e.target.value)}
                        onBlur={() => handleLineBlur(line.id, "quantity")}
                        aria-label="Aantal"
                        placeholder="Aantal"
                        className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={line.totalInput ?? formatEditableAmount(line.total)}
                        onFocus={(e) => {
                          if (e.target.value === "0") e.target.select();
                        }}
                        onChange={(e) => handleLineChange(line.id, "total", e.target.value)}
                        onBlur={() => handleLineBlur(line.id, "total")}
                        aria-label="Bedrag"
                        placeholder="0,00"
                        className="col-span-3 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-slate-950 font-medium"
                      />
                      <button
                        type="button"
                        onClick={() => handleRemoveDraftLine(line.id)}
                        disabled={draft.lines.length <= 1}
                        aria-label="Regel verwijderen"
                        className="col-span-1 rounded-lg py-1.5 text-center text-xs text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-30"
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                <div className="mt-3 flex justify-end text-sm font-bold">
                  Totaal: {formatEuro(draftTotal)}
                </div>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Betaallink (optioneel)
                  </label>
                  {normalizedDefaults.defaultPaymentLink && !draft.paymentLink && (
                    <button
                      type="button"
                      onClick={() =>
                        setDraft({
                          ...draft,
                          paymentLink: normalizedDefaults.defaultPaymentLink
                        })
                      }
                      className="text-[11px] font-medium text-blue-600 hover:underline dark:text-blue-400"
                    >
                      Gebruik standaard betaallink
                    </button>
                  )}
                </div>
                <input
                  type="url"
                  value={draft.paymentLink || ""}
                  onChange={(e) => setDraft({ ...draft, paymentLink: e.target.value })}
                  placeholder="https://betaalverzoek.rabobank.nl/..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 px-6 py-4 dark:border-slate-800">
              <button
                type="button"
                onClick={closeEditorWithoutSave}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Annuleren
              </button>
              <button
                type="submit"
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${accent?.primaryBtn || "bg-orange-600 text-white"}`}
              >
                Opslaan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Factuur Inzichtelijke Preview & PDF Modal */}
      {previewModalOpen && previewInvoice && (
        <div
          onClick={closePreviewModal}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 sm:p-4 backdrop-blur-xs overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex flex-col w-full max-w-4xl max-h-[96vh] rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl overflow-hidden"
          >
            {/* Toolbar bovenaan (no-print) */}
            <div className="no-print flex flex-wrap items-center justify-between border-b border-slate-800 bg-slate-900 px-5 py-3 gap-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-white">
                  Factuurvoorbeeld — {previewInvoice.invoiceNumber}
                </span>
                <span
                  className={`rounded-md px-2 py-0.5 text-[11px] font-semibold ${getInvoiceStatusBadgeClass(
                    previewInvoice.status,
                    { darkToolbar: true }
                  )}`}
                >
                  {formatInvoiceStatusLabel(previewInvoice.status)}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadPdf}
                  className="flex items-center gap-1.5 rounded-xl bg-orange-600 hover:bg-orange-700 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm transition"
                >
                  {DownloadIcon && <DownloadIcon className="h-3.5 w-3.5" />}
                  <span>Download PDF</span>
                </button>
                <button
                  type="button"
                  onClick={handlePrintInvoice}
                  className="flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition"
                >
                  {PrinterIcon && <PrinterIcon className="h-3.5 w-3.5" />}
                  <span>Afdrukken</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    closePreviewModal();
                    openEditInvoiceModal(previewInvoice);
                  }}
                  className="rounded-xl border border-slate-700 bg-slate-800 hover:bg-slate-700 px-3 py-1.5 text-xs font-medium text-slate-200 transition"
                >
                  Bewerken
                </button>
                <button
                  type="button"
                  onClick={closePreviewModal}
                  className="rounded-xl p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* A4 Sheet Preview Area */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-8 flex justify-center bg-slate-800/80">
              <div
                id="invoice-print-area"
                className="w-full max-w-[210mm] bg-white text-slate-900 p-8 sm:p-12 shadow-xl flex flex-col justify-between font-sans"
                style={{
                  boxSizing: "border-box",
                  minHeight: "296mm",
                  maxHeight: "296mm",
                  height: "296mm",
                  overflow: "hidden"
                }}
              >
                {/* Top section: Header with Recipient & Sender Logo/Details */}
                <div>
                  <div className="flex justify-between items-start gap-4">
                    {/* Left: Recipient */}
                    <div className="text-sm font-medium text-slate-900 space-y-0.5 pt-2">
                      <p className="font-semibold text-base">
                        {previewInvoice.clientName || "Ontvanger / Lid"}
                      </p>
                      {previewInvoice.clientAddress && <p>{previewInvoice.clientAddress}</p>}
                      {previewInvoice.clientPostalCity && (
                        <p>{previewInvoice.clientPostalCity}</p>
                      )}
                      {previewInvoice.clientEmail && (
                        <p className="text-xs text-slate-600">{previewInvoice.clientEmail}</p>
                      )}
                    </div>

                    {/* Right: Sender logo and details */}
                    <div className="flex flex-col items-end text-right">
                      {normalizedDefaults.logoUrl ? (
                        <img
                          src={normalizedDefaults.logoUrl}
                          alt="Logo"
                          className="max-h-20 max-w-[200px] object-contain mb-3"
                        />
                      ) : (
                        <div className="text-lg font-black text-slate-900 tracking-tight mb-2">
                          {normalizedDefaults.senderName}
                        </div>
                      )}
                      <div className="text-xs text-slate-800 space-y-0.5 leading-relaxed font-normal">
                        <p className="font-semibold text-slate-900">
                          {normalizedDefaults.senderName}
                        </p>
                        {normalizedDefaults.senderAddress && (
                          <p>{normalizedDefaults.senderAddress}</p>
                        )}
                        {normalizedDefaults.senderPostalCity && (
                          <p>{normalizedDefaults.senderPostalCity}</p>
                        )}
                        {normalizedDefaults.senderIban && (
                          <p>IBAN {normalizedDefaults.senderIban}</p>
                        )}
                        {normalizedDefaults.senderEmail && (
                          <p>{normalizedDefaults.senderEmail}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Metadata Section */}
                  <div className="mt-12 mb-8">
                    <h1 className="text-2xl font-bold tracking-tight text-slate-900 mb-5">
                      Factuur
                    </h1>
                    <div className="space-y-1.5 text-sm">
                      {previewInvoice.subject && (
                        <div className="grid grid-cols-[140px_1fr]">
                          <span className="font-bold text-slate-900">Onderwerp:</span>
                          <span className="text-slate-900">{previewInvoice.subject}</span>
                        </div>
                      )}
                      <div className="grid grid-cols-[140px_1fr]">
                        <span className="font-bold text-slate-900">Factuurnummer:</span>
                        <span className="text-slate-900 font-semibold">
                          {previewInvoice.invoiceNumber}
                        </span>
                      </div>
                      <div className="grid grid-cols-[140px_1fr]">
                        <span className="font-bold text-slate-900">Factuurdatum:</span>
                        <span className="text-slate-900">
                          {formatDisplayDate(previewInvoice.issueDate || todayStr)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Line items section */}
                  <div className="mt-8 mb-8">
                    <div className="space-y-3.5">
                      {(previewInvoice.lines || []).map((line, idx) => (
                        <div
                          key={line.id || idx}
                          className="flex items-center justify-between text-sm py-0.5"
                        >
                          <span className="text-slate-900 font-normal pr-4">
                            {line.subject || `Regel ${idx + 1}`}
                          </span>
                          <div className="flex items-center gap-6 tabular-nums font-normal text-right shrink-0">
                            <span className="w-12 text-slate-800 text-left">EUR</span>
                            <span className="w-24 text-right text-slate-900">
                              {formatDutchAmount(line.total)}
                            </span>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Totaalbedrag row with accounting border */}
                    <div className="mt-10 pt-4 flex items-start justify-between text-sm">
                      <span className="font-bold text-slate-900">Totaalbedrag</span>
                      <div className="flex flex-col items-end">
                        <div className="flex items-center gap-6 tabular-nums border-t border-slate-900 border-b-4 border-double border-slate-900 py-1 font-bold">
                          <span className="w-12 text-slate-900 text-left">EUR</span>
                          <span className="w-24 text-right text-slate-900">
                            {formatDutchAmount(
                              typeof previewInvoice.totalAmount === "number"
                                ? previewInvoice.totalAmount
                                : calculateInvoiceTotal(previewInvoice.lines || [])
                            )}
                          </span>
                        </div>
                        {normalizedDefaults.vatNotice && (
                          <p className="mt-1.5 text-xs italic text-slate-700">
                            {normalizedDefaults.vatNotice}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom section: Payment info and sponsor */}
                <div className="mt-auto pt-8">
                  <div className="text-xs text-slate-800 leading-relaxed space-y-3.5 max-w-xl">
                    <p>
                      Wij verzoeken u vriendelijk het totaalbedrag per omgaande over te maken
                      op rekeningnummer
                      <br />
                      <strong className="text-slate-900 font-semibold whitespace-nowrap">
                        {normalizedDefaults.senderIban}
                      </strong>
                      {normalizedDefaults.senderAccountHolder
                        ? ` t.n.v. ${normalizedDefaults.senderAccountHolder}`
                        : ""}{" "}
                      onder vermelding van het factuurnummer.
                    </p>

                    {previewInvoice.paymentLink && (
                      <div>
                        <p className="font-normal text-slate-800 mb-1">
                          Let op! U kunt voor de betaling ook gebruik maken van de onderstaande link
                          naar een betaalverzoek
                        </p>
                        <a
                          href={previewInvoice.paymentLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-600 underline break-all font-medium hover:text-blue-800"
                        >
                          {previewInvoice.paymentLink}
                        </a>
                      </div>
                    )}
                  </div>

                  {/* Optional Sponsor block at bottom right */}
                  {(normalizedDefaults.sponsorLogoUrl || normalizedDefaults.sponsorLabel) && (
                    <div className="mt-6 flex flex-col items-end">
                      {normalizedDefaults.sponsorLogoUrl && (
                        <img
                          src={normalizedDefaults.sponsorLogoUrl}
                          alt={normalizedDefaults.sponsorLabel || "Sponsor"}
                          className="max-h-14 max-w-[150px] object-contain mb-1"
                        />
                      )}
                      {normalizedDefaults.sponsorLabel && (
                        <span className="text-[11px] font-semibold text-sky-700 tracking-wide">
                          {normalizedDefaults.sponsorLabel}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Standaardinstellingen modal */}
      {defaultsModalOpen && (
        <div
          onClick={closeDefaultsWithoutSave}
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveDefaultsForm}
            className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900 max-h-[90vh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                Standaardinstellingen facturen
              </h3>
              <button
                type="button"
                onClick={closeDefaultsWithoutSave}
                className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ✕
              </button>
            </div>

            <div className="mt-4 space-y-4">
              {/* Bedrijfslogo upload */}
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                  Bedrijfslogo (hoofdlogo)
                </span>
                <div className="flex items-center gap-4">
                  {defaultsDraft.logoUrl ? (
                    <div className="flex items-center gap-3">
                      <img
                        src={defaultsDraft.logoUrl}
                        alt="Huidig logo"
                        className="h-12 max-w-[120px] object-contain rounded border border-slate-200 bg-white p-1 dark:border-slate-700"
                      />
                      <button
                        type="button"
                        onClick={() => setDefaultsDraft({ ...defaultsDraft, logoUrl: "" })}
                        className="rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-400"
                      >
                        Verwijder logo
                      </button>
                    </div>
                  ) : (
                    <label className="cursor-pointer inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
                      <span>Upload logo (PNG / JPG)</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) {
                            resizeImageToDataUrl(file, 400, (dataUrl) => {
                              setDefaultsDraft((prev) => ({ ...prev, logoUrl: dataUrl }));
                            });
                          }
                        }}
                      />
                    </label>
                  )}
                </div>
              </div>

              {/* Bedrijfsgegevens afzender */}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Afzendernaam / contactpersoon
                  </label>
                  <input
                    type="text"
                    value={defaultsDraft.senderName}
                    onChange={(e) =>
                      setDefaultsDraft({ ...defaultsDraft, senderName: e.target.value })
                    }
                    placeholder="bijv. Nik van der Wel | Penningmeester"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    E-mailadres afzender
                  </label>
                  <input
                    type="email"
                    value={defaultsDraft.senderEmail || ""}
                    onChange={(e) =>
                      setDefaultsDraft({ ...defaultsDraft, senderEmail: e.target.value })
                    }
                    placeholder="bijv. Penningmeester@verburchtennis.nl"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Adresregel (straat en nr)
                  </label>
                  <input
                    type="text"
                    value={defaultsDraft.senderAddress || ""}
                    onChange={(e) =>
                      setDefaultsDraft({ ...defaultsDraft, senderAddress: e.target.value })
                    }
                    placeholder="bijv. Arckelweg 20 B"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Postcode en plaats
                  </label>
                  <input
                    type="text"
                    value={defaultsDraft.senderPostalCity || ""}
                    onChange={(e) =>
                      setDefaultsDraft({ ...defaultsDraft, senderPostalCity: e.target.value })
                    }
                    placeholder="bijv. 2685 SM Poeldijk"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    IBAN
                  </label>
                  <input
                    type="text"
                    value={defaultsDraft.senderIban || ""}
                    onChange={(e) =>
                      setDefaultsDraft({ ...defaultsDraft, senderIban: e.target.value })
                    }
                    placeholder="bijv. NL11 RABO 0142 2136 91"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Tenaamstelling rekening
                  </label>
                  <input
                    type="text"
                    value={defaultsDraft.senderAccountHolder || ""}
                    onChange={(e) =>
                      setDefaultsDraft({
                        ...defaultsDraft,
                        senderAccountHolder: e.target.value
                      })
                    }
                    placeholder="bijv. Tennis Vereniging Verburch"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Btw-vermelding
                  </label>
                  <input
                    type="text"
                    value={defaultsDraft.vatNotice || ""}
                    onChange={(e) =>
                      setDefaultsDraft({ ...defaultsDraft, vatNotice: e.target.value })
                    }
                    placeholder="Btw niet van toepassing"
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Standaard betaallink
                  </label>
                  <input
                    type="url"
                    value={defaultsDraft.defaultPaymentLink || ""}
                    onChange={(e) =>
                      setDefaultsDraft({
                        ...defaultsDraft,
                        defaultPaymentLink: e.target.value
                      })
                    }
                    placeholder="https://betaalverzoek.rabobank.nl/..."
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-950"
                  />
                </div>
              </div>

              {/* Optioneel sponsorlogo */}
              <div className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
                <span className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-2">
                  Sponsor (optioneel, onderaan de factuur)
                </span>
                <div className="grid gap-3 sm:grid-cols-2 items-center">
                  <div>
                    {defaultsDraft.sponsorLogoUrl ? (
                      <div className="flex items-center gap-3">
                        <img
                          src={defaultsDraft.sponsorLogoUrl}
                          alt="Sponsor logo"
                          className="h-10 max-w-[120px] object-contain rounded border border-slate-200 bg-white p-1 dark:border-slate-700"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setDefaultsDraft({ ...defaultsDraft, sponsorLogoUrl: "" })
                          }
                          className="rounded-lg border border-rose-200 bg-rose-50 px-2 py-1 text-xs font-medium text-rose-600 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-400"
                        >
                          Verwijder
                        </button>
                      </div>
                    ) : (
                      <label className="cursor-pointer inline-flex items-center gap-2 rounded-xl border border-dashed border-slate-300 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800">
                        <span>Upload sponsorlogo</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) {
                              resizeImageToDataUrl(file, 300, (dataUrl) => {
                                setDefaultsDraft((prev) => ({
                                  ...prev,
                                  sponsorLogoUrl: dataUrl
                                }));
                              });
                            }
                          }}
                        />
                      </label>
                    )}
                  </div>
                  <div>
                    <input
                      type="text"
                      value={defaultsDraft.sponsorLabel || ""}
                      onChange={(e) =>
                        setDefaultsDraft({ ...defaultsDraft, sponsorLabel: e.target.value })
                      }
                      placeholder="bijv. Parksponsor"
                      className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2 border-t border-slate-100 pt-4 dark:border-slate-800">
              <button
                type="button"
                onClick={closeDefaultsWithoutSave}
                className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-medium hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                Annuleren
              </button>
              <button
                type="submit"
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${accent?.primaryBtn || "bg-orange-600 text-white"}`}
              >
                Opslaan
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

export {
DEFAULT_INVOICE_DEFAULTS,
normalizeInvoiceDefaults,
calculateInvoiceTotal,
getNextInvoiceNumber,
FocusFlowInvoicesSection
};
