import { prisma } from "./prisma";

/** Day book (cash holder on bills + Analytics → Day book): off until an admin turns it on. */
export async function isDayBookOn() {
  const row = await prisma.appSetting.findUnique({ where: { key: "dayBook" } });
  return row?.value === "on";
}

export async function setDayBookOn(on: boolean, by?: string | null) {
  await prisma.appSetting.upsert({
    where: { key: "dayBook" },
    create: { key: "dayBook", value: on ? "on" : "off", updatedBy: by ?? null },
    update: { value: on ? "on" : "off", updatedBy: by ?? null },
  });
}
