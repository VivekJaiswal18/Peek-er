// import 'dotenv/config'
import { langsmithClient } from '../langSmith-client';
import { goldenExamples } from '../goldenDataset';

async function main() {
  const dataset = await langsmithClient.createDataset('code-review-golden-v6', {
    description: 'Golden dataset for code review agent evaluation',
  });

  console.log(`Created dataset: ${dataset.id}`);

  for (const ex of goldenExamples) {
    await langsmithClient.createExample(ex.inputs, ex.outputs, { datasetId: dataset.id });
  }

  console.log(`Uploaded ${goldenExamples.length} examples`);
}

main().catch(console.error);
