const inchesToCm = (inches) => Number((inches * 2.54).toFixed(2));
const { presets: standardPresets } = require(
  "../../../../shared/polybag_presets.json"
);
const standardPresetByKey = new Map(
  standardPresets.map((preset) => [preset.key, preset])
);

const presets = [
  ["6x8", 6, 8],
  ["8x6", 8, 6],
  ["8x10", 8, 10],
  ["8x12", 8, 12],
  ["10x12", 10, 12],
  ["10x14", 10, 14],
  ["12x16", 12, 16],
  ["14x18", 14, 18],
  ["16x20", 16, 20],
  ["18x24", 18, 24],
].map(([key, nominalWidthIn, nominalLengthIn]) => ({
  key,
  label: `${nominalWidthIn} × ${nominalLengthIn} in`,
  nominalDimensionsCm: {
    lengthCm: inchesToCm(nominalLengthIn),
    widthCm: inchesToCm(nominalWidthIn),
  },
}));

const presetByKey = new Map(
  presets.map((preset) => {
    const standardPreset = standardPresetByKey.get(preset.key);
    return [
      preset.key,
      standardPreset ? { ...preset, ...standardPreset } : preset,
    ];
  })
);

module.exports = {
  getPolybagPreset: (key) => presetByKey.get(key) || null,
  listPolybagPresets: () =>
    standardPresets.map((preset) => ({ ...preset })),
};
