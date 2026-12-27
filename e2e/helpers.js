// Steps shared by specs that use the menus in the top strip and the room banner.
export async function setTheme(page, name) {
  await page.getByRole("button", { name: /^Color theme/ }).click();
  await page.getByRole("button", { name, exact: true }).click();
}
export async function startAddHouse(page) {
  await page.locator("[data-house-toggle]").click();
  await page.locator("[data-house-add]").click();
}
// Backup actions live in a menu, which phones hide while a room is open.
export async function backupAction(page, name) {
  await page.getByRole("button", { name: "Backup and storage", exact: true }).click();
  await page.getByRole("button", { name, exact: true }).click();
}
// Phones keep the less common room actions behind More options.
export async function roomAction(page, name) {
  const more = page.getByRole("button", { name: "More options", exact: true });
  if (await more.isVisible()) await more.click();
  await page.getByRole("button", { name, exact: true }).click();
}
// An empty space offers the button on the page; otherwise it is a room tool.
export async function addContainer(page) {
  await page.locator("h1").waitFor();
  const buttons = page.locator("[data-add-location]").filter({ visible: true });
  if (!await buttons.count()) await page.getByRole("button", { name: "More options", exact: true }).click();
  await buttons.first().click();
}
export async function openAllItems(page) {
  await page.getByRole("button", { name: "Haven home", exact: true }).click();
  await page.getByRole("button", { name: /^All items/ }).click();
}
// The window's width, plus anything that sticks out sideways. The scrollbar's own space does not count.
export const pageWidth = (page) => page.evaluate(() => {
  const page = document.documentElement;
  return innerWidth + page.scrollWidth - page.getBoundingClientRect().width;
});
