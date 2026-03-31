const bcrypt = require('bcrypt');
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

async function main() {
  const email = process.argv[2] || 'admin@prakritify.com';
  const password = process.argv[3] || 'Admin@123456';
  const fullName = process.argv[4] || 'Platform Admin';

  const passwordHash = await bcrypt.hash(password, 12);

  const user = await prisma.user.upsert({
    where: { email },
    update: {
      passwordHash,
      fullName,
      role: 'SUPER_ADMIN',
      isActive: true,
      blockedAt: null,
      blockedReason: null,
      deletedAt: null,
    },
    create: {
      email,
      passwordHash,
      fullName,
      role: 'SUPER_ADMIN',
      isActive: true,
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: true,
      isActive: true,
    },
  });

  console.log(JSON.stringify({
    message: 'Admin account is ready',
    login: { email, password },
    user,
  }, null, 2));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
