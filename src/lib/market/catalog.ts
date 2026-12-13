export interface MarketItem {
  sku: string;
  title: string;
  stallLocation: string;
  wholesaleCostNaira: number;
  sellerFloorNaira: number;
  openingAskNaira: number;
  streetLowNaira: number;
  streetHighNaira: number;
  buyerMaxBudgetNaira: number;
  defectNotes: string;
  sellerVoiceHint: string;
  buyerVoiceHint: string;
}

export const BALOGUN_CATALOG: readonly MarketItem[] = [
  {
    sku: "ankara-hollandaise-6yd",
    title: "6-Yard Vlisco Hollandaise Wax Print",
    stallLocation: "Balogun Market · Fabric Row Stall 14",
    wholesaleCostNaira: 24_000,
    sellerFloorNaira: 26_500,
    openingAskNaira: 38_000,
    streetLowNaira: 27_000,
    streetHighNaira: 33_000,
    buyerMaxBudgetNaira: 31_000,
    defectNotes: "Original Dutch selvedge stamp; slight fold crease on yard 1 only.",
    sellerVoiceHint: "Mama Titi speaks warm, shrewd Balogun Market English with natural Lagos cadence.",
    buyerVoiceHint: "Tunde speaks polite but firm Lagos shopper English using normal Naira shorthands.",
  },
  {
    sku: "tokunbo-thinkpad-t480s",
    title: "UK-Used ThinkPad T480s (16GB / 512GB)",
    stallLocation: "Computer Village Ikeja · Otigba Plaza B3",
    wholesaleCostNaira: 185_000,
    sellerFloorNaira: 200_000,
    openingAskNaira: 265_000,
    streetLowNaira: 205_000,
    streetHighNaira: 235_000,
    buyerMaxBudgetNaira: 225_000,
    defectNotes: "Clean IPS screen; 81% battery health and faint palm-rest wear.",
    sellerVoiceHint: "Mama Titi defends genuine UK-grade laptops and clean BIOS status.",
    buyerVoiceHint: "Tunde checks battery health and prices against neighboring Otigba stalls.",
  },
  {
    sku: "ofada-rice-50kg",
    title: "50kg Stone-Free Ogun Ofada Rice Sack",
    stallLocation: "Mile 12 Grain Depot · Shed 9",
    wholesaleCostNaira: 68_000,
    sellerFloorNaira: 73_000,
    openingAskNaira: 95_000,
    streetLowNaira: 75_000,
    streetHighNaira: 84_000,
    buyerMaxBudgetNaira: 80_000,
    defectNotes: "Fresh Ogun harvest; double-winnowed bag, minor haulage dust on sack exterior.",
    sellerVoiceHint: "Mama Titi highlights fresh harvest aroma and heavy clean measure.",
    buyerVoiceHint: "Tunde pushes back on transport excuse and anchors at Mile 12 sack rates.",
  },
  {
    sku: "inverter-battery-200ah",
    title: "200Ah Tubular Deep-Cycle Inverter Battery",
    stallLocation: "Alaba International · Power Line G12",
    wholesaleCostNaira: 210_000,
    sellerFloorNaira: 228_000,
    openingAskNaira: 295_000,
    streetLowNaira: 232_000,
    streetHighNaira: 260_000,
    buyerMaxBudgetNaira: 250_000,
    defectNotes: "Fresh November batch seal; 12-month warranty card included.",
    sellerVoiceHint: "Mama Titi emphasizes fresh electrolyte density and real warranty backing.",
    buyerVoiceHint: "Tunde checks warranty terms and compares Alaba bulk cash-and-carry pricing.",
  },
];

export function findMarketItem(sku: string): MarketItem | undefined {
  return BALOGUN_CATALOG.find((item) => item.sku === sku);
}

export function getPublicMarketItem(item: MarketItem) {
  return {
    sku: item.sku,
    title: item.title,
    stallLocation: item.stallLocation,
    openingAskNaira: item.openingAskNaira,
    streetLowNaira: item.streetLowNaira,
    streetHighNaira: item.streetHighNaira,
    buyerMaxBudgetNaira: item.buyerMaxBudgetNaira,
    defectNotes: item.defectNotes,
  };
}
