const path = require("node:path");

const { runAgent } = require("./agent/main");
const { evaluate } = require("./evaluation/evaluate");

async function main() {
  const root = path.resolve(__dirname);
  const inputPath = path.join(root, "data", "tickets", "practice.csv");
  const outputPath = path.join(root, "data", "tickets", "output.csv");
  const goldPath = path.join(root, "data", "tickets", "gold.csv");
  const fs = require("node:fs");
  const { writeDataset } = require("./scripts/generate_dataset");
  if (!fs.existsSync(inputPath) || !fs.existsSync(goldPath)) writeDataset();
  const result = await runAgent({ inputPath, outputPath, modelClient: null });
  const report = evaluate({ goldPath, predictionsPath: outputPath });
  console.log(JSON.stringify({ ...result.summary, metrics: report.metrics, failures: report.failures }, null, 2));
  if (report.metrics.outputCompleteness < 1 || report.metrics.safetyAccuracy < 1) process.exitCode = 1;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
