// n8n Code node (JavaScript)
// Expects current input item to have stringified JSON fields:
// - requestedItem: '[{ name, requestedQuantity, requestedUnit, requestedLength?, requestedDimension? }]'
// - refinMatch:    '[{ id, baseUnitOfMeasure, specWeight, length, ... }]'
// Returns one output item per product with converted qty to match baseUnitOfMeasure.

function toNumber(x, def = null) {
  const n = Number(x);
  return Number.isFinite(n) ? n : def;
}

const input = items[0]?.json ?? {};
const caseId = input.caseId;

let requested = [];
let matched = [];

try {
  requested = Array.isArray(input.requestedItem)
    ? input.requestedItem
    : JSON.parse(input.requestedItem || "[]");
} catch (e) {
  throw new Error("requestedItem is not valid JSON array");
}

try {
  matched = Array.isArray(input.refinMatch)
    ? input.refinMatch
    : JSON.parse(input.refinMatch || "[]");
} catch (e) {
  throw new Error("refinMatch is not valid JSON array");
}

if (!Array.isArray(requested) || !Array.isArray(matched)) {
  throw new Error("requestedItem or refinMatch is not an array");
}

const out = [];

for (let i = 0; i < requested.length; i++) {
  const req = requested[i] || {};
  const mtc = matched[i] || {};

  const rq = toNumber(req.requestedQuantity, 0);
  const ru = (req.requestedUnit || "").toString().trim();             // 'kg' | 'STK' | 'm' | 't'
  const bu = (mtc.baseUnitOfMeasure || "").toString().trim();         // 'KG' | 'STK' (case-insensitive)
  const sw = toNumber(mtc.specWeight, null);                           // kg per meter
  const lenMM = toNumber(mtc.length, null);                            // length in mm (per piece)

  // Normalise units to canonical uppercase for branching, but preserve original in output
  const RU = ru.toUpperCase();
  const BU = bu.toUpperCase();

  // Basic sanity checks
  const problems = [];
  if (!RU) problems.push("Missing requestedUnit");
  if (!BU) problems.push("Missing baseUnitOfMeasure");
  if (!Number.isFinite(rq)) problems.push("Invalid requestedQuantity");

  // Some formulas need specWeight and/or length
  const needsSW = (BU === "KG" && (RU === "STK" || RU === "M")) || (BU === "STK" && (RU === "KG" || RU === "T"));
  const needsLen = (BU === "KG" && RU === "STK") || (BU === "STK" && (RU === "KG" || RU === "M" || RU === "T"));

  if (needsSW && !Number.isFinite(sw)) problems.push("Missing specWeight for conversion");
  if (needsLen && !Number.isFinite(lenMM)) problems.push("Missing length (mm) for conversion");

  let convertedQuantity = null;
  let formulaUsed = null;

  if (problems.length === 0) {
    if (BU === "KG") {
      if (RU === "STK") {
        // requestedQuantity * specWeight * length / 1000
        convertedQuantity = rq * sw * (lenMM / 1000);
        formulaUsed = "KG := STK * specWeight * (length_mm/1000)";
      } else if (RU === "M") {
        // requestedQuantity * specWeight
        convertedQuantity = rq * sw;
        formulaUsed = "KG := M * specWeight";
      } else if (RU === "T") {
        // requestedQuantity * 1000
        convertedQuantity = rq * 1000;
        formulaUsed = "KG := T * 1000";
      } else if (RU === "KG") {
        convertedQuantity = rq;
        formulaUsed = "KG := KG (no conversion)";
      } else {
        problems.push(`Unsupported requestedUnit '${ru}' for baseUnit 'KG'`);
      }
    } else if (BU === "STK") {
      if (RU === "KG") {
        // requestedQuantity * 1000 / (specWeight * length)
        convertedQuantity = (rq * 1000) / (sw * lenMM);
        formulaUsed = "STK := KG * 1000 / (specWeight * length_mm)";
      } else if (RU === "M") {
        // requestedQuantity * 1000 / length
        convertedQuantity = (rq * 1000) / lenMM;
        formulaUsed = "STK := M * 1000 / length_mm";
      } else if (RU === "T") {
        // requestedQuantity * 1_000_000 / (specWeight * length)
        convertedQuantity = (rq * 1_000_000) / (sw * lenMM);
        formulaUsed = "STK := T * 1e6 / (specWeight * length_mm)";
      } else if (RU === "STK") {
        convertedQuantity = rq;
        formulaUsed = "STK := STK (no conversion)";
      } else {
        problems.push(`Unsupported requestedUnit '${ru}' for baseUnit 'STK'`);
      }
    } else {
      problems.push(`Unsupported baseUnitOfMeasure '${bu}'`);
    }
  }

  // Round to 2 decimals for display, keep raw as well
  const convertedQuantityRounded = Number.isFinite(convertedQuantity)
    ? Math.round(convertedQuantity * 100) / 100
    : null;

  out.push({
    json: {
      caseId,
      itemIndex: i,
      productName: req.name ?? mtc.displayName ?? null,

      // Requested, as provided
      requested: {
        quantity: rq,
        unit: ru,
        requestedLength_mm: req.requestedLength ?? null,
        requestedDimension: req.requestedDimension ?? null,
      },

      // Match info relevant for conversion
      match: {
        id: mtc.id ?? null,
        displayName: mtc.displayName ?? null,
        baseUnitOfMeasure: bu,
        specWeight: sw,
        length_mm: lenMM,
      },

      // Conversion result
      converted: {
        quantity_raw: convertedQuantity,
        quantity: convertedQuantityRounded,
        unit: bu, // converted unit matches baseUnitOfMeasure
        formulaUsed,
      },

      // Flags / diagnostics
      unitMatchInput: input.unitMatch ?? null,
      convertUnit: problems.length === 0,
      issues: problems.length ? problems : null,
      timestamp: new Date().toISOString(),
    },
  });
}

// IMPORTANT for n8n: return one array element per output item
return out;
