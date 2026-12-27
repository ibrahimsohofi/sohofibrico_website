// Moroccan phone normalisation, shared by the shop routes, customer accounts and the
// notification module. Kept in its own file so `notify.js` and `shopRoutes.js` can both use
// it without requiring each other.

/** Moroccan phone -> "0XXXXXXXXX" (10 digits, 05/06/07/08) or null. Accepts +212 / 00212 / spaces / dashes. */
const normalisePhone = (value) => {
    let digits = String(value ?? "").replace(/\D/g, "");
    if (digits.startsWith("00212")) digits = digits.slice(5);
    else if (digits.startsWith("212")) digits = digits.slice(3);
    if (digits.length === 9) digits = `0${digits}`;
    return /^0[5-8]\d{8}$/.test(digits) ? digits : null;
};

module.exports = {normalisePhone};
