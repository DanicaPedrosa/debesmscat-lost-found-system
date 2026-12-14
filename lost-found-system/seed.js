'use strict';
/**
 * seed.js — Populates the DEBESMSCAT Lost & Found database with demo accounts
 * and realistic sample data covering every workflow status.
 * Run: node seed.js   (safe to re-run: wipes and re-creates demo data)
 */
const { db, hashPassword, notify, recordStatusChange, logActivity } = require('./db');

console.log('Seeding DEBESMSCAT Lost & Found demo data...');

const wipe = db.transaction(() => {
  db.exec(`
    DELETE FROM activity_log; DELETE FROM notifications; DELETE FROM status_history;
    DELETE FROM claims; DELETE FROM matches; DELETE FROM found_items;
    DELETE FROM lost_reports; DELETE FROM sessions; DELETE FROM users;
    DELETE FROM sqlite_sequence;
  `);
});
wipe();

/* ---------- users ---------- */
const insertUser = db.prepare(
  'INSERT INTO users (username, password_hash, role, full_name, email, student_no, department) VALUES (?,?,?,?,?,?,?)'
);
const users = [
  ['admin',   'admin123',   'admin',   'Maria Santos',      'admin@debesmscat.edu.ph',   null, 'Administration'],
  ['staff',   'staff123',   'staff',   'Jose Dela Cruz',    'staff@debesmscat.edu.ph',   null, 'Student Affairs Office'],
  ['student', 'student123', 'student', 'Ana Reyes',         'ana.reyes@student.debesmscat.edu.ph', '2022-04517', 'College of Education'],
  ['jmalan',  'student123', 'student', 'Juan Malan',        'juan.malan@student.debesmscat.edu.ph', '2023-01102', 'College of Agriculture'],
  ['lpadilla','student123', 'student', 'Liza Padilla',      'liza.padilla@student.debesmscat.edu.ph', '2021-09333', 'College of Technology'],
];
const ids = {};
for (const u of users) {
  const info = insertUser.run(...u);
  ids[u[0]] = info.lastInsertRowid;
}
console.log('Inserted', users.length, 'users');

const day = (offset) => {
  const d = new Date(Date.now() + offset * 86400000);
  return d.toISOString().slice(0, 10);
};
const daysAgo = (n) => {
  const d = new Date(Date.now() - n * 86400000);
  return d.toISOString().slice(0, 19).replace('T', ' ');
};

/* ---------- lost reports ---------- */
const insertLost = db.prepare(
  'INSERT INTO lost_reports (reporter_id, category, item_name, description, location, date_lost, status, notes, created_at) VALUES (?,?,?,?,?,?,?,?,?)'
);
const lostReports = [
  // [user, category, name, desc, location, dateLost, status]
  ['student', 'Electronics', 'Samsung Galaxy A14', 'Black phone, cracked screen protector, blue rubber case with cat sticker', 'Library reading area', day(-45), 'released'],
  ['student', 'IDs & Documents', 'DEBESMSCAT Student ID (Ana Reyes)', 'Student ID with green lanyard, name Ana M. Reyes', 'Canteen', day(-40), 'released'],
  ['jmalan',  'Bags & Wallets', 'Blue Nike backpack', 'Blue backpack with white zipper, contains notebooks and a calculator', 'Gymnasium bleachers', day(-30), 'released'],
  ['lpadilla','Keys', 'Key chain with 3 keys and a carabao keychain', 'Silver keys on a woven keychain with a small wooden carabao charm', 'Main Campus covered walk', day(-20), 'closed'],
  ['jmalan',  'Books & School Supplies', 'Green Moleskine notebook', 'Thick green notebook, "AGRI 101" written on the first page', 'Room 204, Agriculture Building', day(-12), 'open'],
  ['student', 'Clothing', 'Gray DEBESMSCAT jacket', 'Medium gray college jacket, name "Reyes" inside the collar', 'Covered court', day(-7), 'open'],
  ['lpadilla','Electronics', 'Red SanDisk 64GB flash drive', 'Small red flash drive with a scratch on the cap', 'Computer Laboratory 2', day(-3), 'matched'],
  ['jmalan',  'Jewelry & Accessories', 'Silver wristwatch', 'Silver Casio watch with black leather strap', 'Canteen table near window', day(-2), 'matched'],
  ['student', 'Utensils & Containers', 'Stainless water tumbler', '1L silver tumbler with "ANARA" engraved', 'Engineering building lobby', day(-1), 'open'],
];
const lostIds = [];
for (const r of lostReports) {
  const info = insertLost.run(ids[r[0]], r[1], r[2], r[3], r[4], r[5], r[6], null, daysAgo(60));
  lostIds.push(info.lastInsertRowid);
}

/* ---------- found items ---------- */
const insertFound = db.prepare(
  'INSERT INTO found_items (recorder_id, category, item_name, description, location_found, date_found, status, storage_note, created_at) VALUES (?,?,?,?,?,?,?,?,?)'
);
const foundItems = [
  // [category, name, desc, location, dateFound, status, storage]
  ['Electronics', 'Samsung Galaxy A14 (black)', 'Black smartphone with cracked screen protector, blue case with cat sticker', 'Library reading area', day(-43), 'released', 'Shelf A, bin 3'],
  ['IDs & Documents', 'Student ID with green lanyard', 'DEBESMSCAT student ID, name visible as Reyes', 'Canteen', day(-39), 'released', 'ID drawer'],
  ['Bags & Wallets', 'Blue Nike backpack', 'Blue backpack, white zippers, contains notebooks and scientific calculator', 'Gymnasium bleachers', day(-29), 'released', 'Shelf B'],
  ['Electronics', 'Red SanDisk 64GB flash drive', 'Red flash drive, scratch on cap', 'Computer Laboratory 2', day(-2), 'matched', 'Small items drawer'],
  ['Jewelry & Accessories', 'Silver Casio wristwatch', 'Silver watch, black leather strap', 'Canteen table near window', day(-1), 'matched', 'Valuables locker'],
  ['Clothing', 'Gray college jacket', 'Medium gray jacket, "DEBESMSCAT" print, name Reyes inside collar', 'Covered court', day(-6), 'reported', 'Rack 2'],
  ['Keys', 'Bunch of 3 keys with carabao charm', 'Silver keys on woven keychain with wooden carabao', 'Covered walk', day(-18), 'unclaimed', 'Key cabinet'],
  ['Books & School Supplies', 'Green Moleskine notebook', 'Thick green notebook, "AGRI 101" on first page', 'Agriculture Building Room 204', day(-10), 'reported', 'Shelf C'],
  ['Sports Equipment', 'Volleyball (Mikasa)', 'Official-size white/blue volleyball, worn grip', 'Gymnasium', day(-25), 'reported', 'Gym storage'],
  ['Utensils & Containers', 'Black lunch box', 'Two-tier black lunch box with faded sticker', 'Canteen', day(-55), 'disposed', 'Disposed box'],
  ['Electronics', 'White earbuds case', 'Small white charging case for wireless earbuds', 'Library computer section', day(-48), 'disposed', 'Disposed box'],
  ['Other', 'Umbrella (black, auto-open)', 'Compact black umbrella', 'Main gate guard house', day(-35), 'unclaimed', 'Umbrella stand'],
];
const foundIds = [];
for (const f of foundItems) {
  const info = insertFound.run(ids.staff, f[0], f[1], f[2], f[3], f[4], f[5], f[6], daysAgo(60));
  foundIds.push(info.lastInsertRowid);
}

/* ---------- matches (released + matched pairs) ---------- */
const insertMatch = db.prepare(
  'INSERT INTO matches (lost_report_id, found_item_id, matched_by, confidence, matched_at) VALUES (?,?,?,?,?)'
);
const pairs = [
  // [lostIdx, foundIdx, matchedDaysAgo, confidence]
  [0, 0, 42, 'exact'],   // phone -> released
  [1, 1, 38, 'exact'],   // ID -> released
  [2, 2, 28, 'exact'],   // backpack -> released
  [6, 3, 2, 'exact'],    // flash drive -> matched (claim pending later)
  [7, 4, 1, 'exact'],    // watch -> matched
];
const matchIds = [];
for (const p of pairs) {
  const info = insertMatch.run(lostIds[p[0]], foundIds[p[1]], ids.staff, p[3], daysAgo(p[2]));
  matchIds.push(info.lastInsertRowid);
}

// bring lost reports of matched pairs in line (they were inserted with statuses already correct except matched pair ones)
db.prepare("UPDATE lost_reports SET status = 'matched' WHERE id IN (?, ?)").run(lostIds[6], lostIds[7]);

/* ---------- claims ---------- */
const insertClaim = db.prepare(
  'INSERT INTO claims (found_item_id, claimant_id, proof_details, contact_info, status, claimed_at, decided_at, decided_by) VALUES (?,?,?,?,?,?,?,?)'
);
// approved claim for a released item (phone)
insertClaim.run(foundIds[0], ids.student,
  'I can unlock the phone; wallpaper is my graduation photo; SIM is Globe ending 4471.',
  '0917-000-4471 / ana.reyes@student.debesmscat.edu.ph',
  'approved', daysAgo(41), daysAgo(41), ids.staff);
// approved claim for released ID
insertClaim.run(foundIds[1], ids.student,
  'ID shows my name, course BSED-2, and my signature at the back.',
  'ana.reyes@student.debesmscat.edu.ph',
  'approved', daysAgo(38), daysAgo(38), ids.staff);
// approved claim for released backpack (different student)
insertClaim.run(foundIds[2], ids.jmalan,
  'Notebooks inside are labeled "Juan Malan"; calculator has my initials JM engraved.',
  'juan.malan@student.debesmscat.edu.ph',
  'approved', daysAgo(28), daysAgo(28), ids.staff);
// pending claim on matched flash drive
insertClaim.run(foundIds[3], ids.lpadilla,
  'The flash drive holds my thesis folder "PADILLA_THESIS_FINAL"; cap scratch matches my memory of dropping it.',
  'liza.padilla@student.debesmscat.edu.ph',
  'pending', daysAgo(1), null, null);

/* ---------- status history ---------- */
recordStatusChange('found_item', foundIds[0], null, 'reported', ids.staff, 'Found item recorded');
recordStatusChange('found_item', foundIds[0], 'reported', 'matched', ids.staff, 'Matched with lost report #' + lostIds[0]);
recordStatusChange('found_item', foundIds[0], 'matched', 'claimed', ids.student, 'Claim filed');
recordStatusChange('found_item', foundIds[0], 'claimed', 'verified', ids.staff, 'Claim approved');
recordStatusChange('found_item', foundIds[0], 'verified', 'released', ids.staff, 'Released to Ana Reyes');
recordStatusChange('found_item', foundIds[2], null, 'reported', ids.staff, 'Found item recorded');
recordStatusChange('found_item', foundIds[2], 'reported', 'matched', ids.staff, 'Matched with lost report #' + lostIds[2]);
recordStatusChange('found_item', foundIds[2], 'matched', 'claimed', ids.jmalan, 'Claim filed');
recordStatusChange('found_item', foundIds[2], 'claimed', 'verified', ids.staff, 'Claim approved');
recordStatusChange('found_item', foundIds[2], 'verified', 'released', ids.staff, 'Released to Juan Malan');
recordStatusChange('found_item', foundIds[6], null, 'reported', ids.staff, 'Found item recorded');
recordStatusChange('found_item', foundIds[6], 'reported', 'unclaimed', ids.staff, 'No match after 18 days');

/* ---------- notifications ---------- */
notify(ids.student, 'match', 'Possible match found!',
  'A found item "Samsung Galaxy A14 (black)" may match your lost report "Samsung Galaxy A14". Visit the Lost & Found office to verify and claim.', 'found-items');
notify(ids.student, 'status', 'Item released',
  'Your lost report "Samsung Galaxy A14" has been closed: the matching item was released to you.', 'lost-items');
notify(ids.jmalan, 'status', 'Item released',
  'Your lost report "Blue Nike backpack" has been closed: the matching item was released to you.', 'lost-items');
notify(ids.lpadilla, 'status', 'Claim received',
  'Your claim on the red SanDisk 64GB flash drive is under review by the Lost & Found office.', 'claims');
notify(ids.staff, 'claim', 'New claim filed',
  'Liza Padilla filed a claim on found item "Red SanDisk 64GB flash drive" (Found #' + foundIds[3] + '). Review and verify ownership.', 'claims');
notify(ids.admin, 'claim', 'New claim filed',
  'Liza Padilla filed a claim on found item "Red SanDisk 64GB flash drive" (Found #' + foundIds[3] + ').', 'claims');
notify(ids.admin, 'system', 'Items awaiting disposal',
  'There are unclaimed items awaiting disposal review (e.g., "Umbrella (black, auto-open)").', 'found-items');

/* ---------- activity log ---------- */
const log = db.prepare(
  'INSERT INTO activity_log (user_id, username, role, action, entity_type, entity_id, details, created_at) VALUES (?,?,?,?,?,?,?,?)'
);
log.run(ids.admin, 'admin', 'admin', 'LOGIN', 'user', ids.admin, 'admin logged in', daysAgo(60));
log.run(ids.admin, 'admin', 'admin', 'CREATE_USER', 'user', ids.staff, 'Created staff account "staff" (Jose Dela Cruz)', daysAgo(60));
log.run(ids.admin, 'admin', 'admin', 'CREATE_USER', 'user', ids.student, 'Created student account "student" (Ana Reyes)', daysAgo(60));
log.run(ids.staff, 'staff', 'staff', 'CREATE_FOUND_ITEM', 'found_item', foundIds[0], 'Recorded found item "Samsung Galaxy A14 (black)" found at Library reading area', daysAgo(43));
log.run(ids.student, 'student', 'student', 'CREATE_LOST_REPORT', 'lost_report', lostIds[0], 'Reported lost item "Samsung Galaxy A14" (Electronics) lost at Library reading area', daysAgo(45));
log.run(ids.staff, 'staff', 'staff', 'MATCH_ITEMS', 'match', matchIds[0], 'Matched lost report #' + lostIds[0] + ' with found item #' + foundIds[0], daysAgo(42));
log.run(ids.student, 'student', 'student', 'FILE_CLAIM', 'claim', 1, 'Filed claim on found item #' + foundIds[0], daysAgo(41));
log.run(ids.staff, 'staff', 'staff', 'CLAIM_APPROVED', 'claim', 1, 'Approved claim #1 on found item #' + foundIds[0], daysAgo(41));
log.run(ids.staff, 'staff', 'staff', 'STATUS_CHANGE', 'found_item', foundIds[0], 'Found item "Samsung Galaxy A14 (black)" moved verified -> released', daysAgo(40));
log.run(ids.staff, 'staff', 'staff', 'CREATE_FOUND_ITEM', 'found_item', foundIds[6], 'Recorded found item "Bunch of 3 keys with carabao charm" found at Covered walk', daysAgo(18));
log.run(ids.staff, 'staff', 'staff', 'STATUS_CHANGE', 'found_item', foundIds[6], 'Found item moved reported -> unclaimed: no match after 18 days', daysAgo(5));
log.run(ids.admin, 'admin', 'admin', 'DISPOSE_ITEM', 'found_item', foundIds[9], 'Disposed of unclaimed item "Black lunch box" (Found #' + foundIds[9] + '): turned over to campus maintenance', daysAgo(4));
log.run(ids.student, 'student', 'student', 'CREATE_LOST_REPORT', 'lost_report', lostIds[5], 'Reported lost item "Gray DEBESMSCAT jacket" (Clothing) lost at Covered court', daysAgo(7));

console.log('Seed complete.');
console.log('Demo accounts:  admin/admin123 (admin)   staff/staff123 (staff)   student/student123 (student)');
console.log(`Sample data: ${lostReports.length} lost reports, ${foundItems.length} found items, ${pairs.length} matches, 4 claims.`);