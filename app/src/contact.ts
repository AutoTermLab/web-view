// The maintainer's contact details. The address is put together when the page runs and isn't written out whole in the
// source, the built files or the repo (which is public), so scrapers looking for an address (name, at sign, domain) find none.
export const CONTACT_NAME = "Cameron Cummins";
const PARTS = ["cameron.cummins", "utexas.edu"];

export function contactEmail(): string {
  return PARTS.join("@");
}
