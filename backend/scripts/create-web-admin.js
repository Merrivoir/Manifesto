const { PrismaClient } = require('@prisma/client');
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const prisma = new PrismaClient();

function readArg(name) {
  const prefix = `--${name}=`;
  const arg = process.argv.find((item) => item.startsWith(prefix));
  return arg ? arg.slice(prefix.length).trim() : null;
}

function normalizePhone(phone) {
  if (!phone) return null;
  let cleanPhone = phone.replace(/\D/g, '');
  if (cleanPhone.length === 11 && cleanPhone.startsWith('8')) {
    cleanPhone = `7${cleanPhone.slice(1)}`;
  }
  return cleanPhone || null;
}

async function main() {
  const phone = normalizePhone(readArg('phone'));
  const email = readArg('email');
  const firstName = readArg('firstName') || 'Admin';
  const lastName = readArg('lastName') || null;
  const role = (readArg('role') || 'ADMIN').toUpperCase();

  if (!phone) {
    throw new Error('Pass --phone=77001234567 (optional: --email=..., --role=ADMIN|MANAGER|WORKER|CLIENT)');
  }

  const allowedRoles = ['ADMIN', 'MANAGER', 'WORKER', 'CLIENT'];
  if (!allowedRoles.includes(role)) {
    throw new Error(`Invalid --role=${role}. Allowed: ${allowedRoles.join(', ')}`);
  }

  const user = await prisma.user.upsert({
    where: { phone },
    update: {
      email: email || undefined,
      firstName,
      lastName,
      role,
      isActive: true,
    },
    create: {
      phone,
      email,
      firstName,
      lastName,
      role,
      isActive: true,
    },
  });

  console.log('Web portal user is ready:', {
    id: user.id,
    phone: user.phone,
    email: user.email,
    firstName: user.firstName,
    lastName: user.lastName,
    role: user.role,
    isActive: user.isActive,
  });
}

main()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
