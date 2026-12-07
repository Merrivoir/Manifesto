require('dotenv').config();
const learningService = require('../src/domains/web/classification/verified-learning.service');
const prisma = require('../src/platform/database/prisma');

const includeImages = process.argv.includes('--include-images');
learningService.rebuildIndex({
  includeImages,
  onProgress: ({ processed, total }) => {
    if (processed === total || processed % 50 === 0) console.log(`${processed}/${total}`);
  }
}).then(result => {
  console.log(JSON.stringify(result));
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
