require('dotenv').config();
const evaluationService = require('../src/domains/web/classification/recognition-evaluation.service');
const prisma = require('../src/platform/database/prisma');

evaluationService.report({
  from: process.argv[2] || undefined,
  to: process.argv[3] || undefined
}).then(report => {
  console.log(JSON.stringify(report, null, 2));
}).catch(error => {
  console.error(error.message);
  process.exitCode = 1;
}).finally(() => prisma.$disconnect());
