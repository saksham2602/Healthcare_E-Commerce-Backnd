import { PrismaClient } from '@prisma/client';

async function main() {
  const prisma = new PrismaClient();
  const policies = await prisma.returnPolicy.findMany();
  console.log('Current Return Policies:', JSON.stringify(policies, null, 2));
  await prisma.$disconnect();
}

main();
