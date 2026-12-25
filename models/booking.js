const db = require("../utils/databaseUtil");

// Get all bookings for a guest
const findByGuestId = async (guestId) => {
  const [rows] = await db.query(
    `SELECT b.*, h.houseName, h.price, h.location, h.photo, h.rating 
     FROM bookings b 
     JOIN homes h ON b.property_id = h.id 
     WHERE b.guest_id = ? 
     ORDER BY b.booking_date DESC`,
    [guestId],
  );
  return rows;
};

// Get a specific booking
const findById = async (bookingId) => {
  const [rows] = await db.query(
    `SELECT b.*, h.houseName, h.price, h.location, h.photo, h.description 
     FROM bookings b 
     JOIN homes h ON b.property_id = h.id 
     WHERE b.booking_id = ?`,
    [bookingId],
  );
  return rows[0] || null;
};

// Create a booking only if the dates are still free. Returns the new id, or null.
// Locking the property row makes simultaneous requests for it wait for each other,
// so two guests can never both get the same dates.
const createIfFree = async ({
  property_id,
  guest_id,
  check_in_date,
  check_out_date,
  total_price,
  status,
}) => {
  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query("SELECT id FROM homes WHERE id = ? FOR UPDATE", [property_id]);
    const [clash] = await connection.query(
      `SELECT booking_id FROM bookings
       WHERE property_id = ?
         AND status != 'cancelled'
         AND check_in_date  < ?
         AND check_out_date > ?
       LIMIT 1`,
      [property_id, check_out_date, check_in_date],
    );
    if (clash.length > 0) {
      await connection.rollback();
      return null;
    }
    const [result] = await connection.query(
      `INSERT INTO bookings (property_id, guest_id, check_in_date, check_out_date, total_price, status)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [property_id, guest_id, check_in_date, check_out_date, total_price, status || "confirmed"],
    );
    await connection.commit();
    return result.insertId;
  } catch (err) {
    await connection.rollback();
    throw err;
  } finally {
    connection.release();
  }
};

// Cancel a booking. Only the guest who made it can.
const cancel = async (bookingId, guestId) => {
  await db.query(
    "UPDATE bookings SET status = 'cancelled' WHERE booking_id = ? AND guest_id = ?",
    [bookingId, guestId],
  );
};

// Get all bookings for a host's properties
const findByHostId = async (hostId) => {
  const [rows] = await db.query(
    `SELECT b.*, h.houseName, h.photo, CONCAT(u.firstName, ' ', u.lastName) as guest_name, u.email as guest_email
     FROM bookings b 
     JOIN homes h ON b.property_id = h.id 
     JOIN users u ON b.guest_id = u.id
     WHERE h.host_id = ? 
     ORDER BY b.check_in_date DESC`,
    [hostId],
  );
  return rows;
};

module.exports = { findByGuestId, findByHostId, findById, createIfFree, cancel };
