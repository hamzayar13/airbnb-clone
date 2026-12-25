const Home = require("../models/home");
const User = require("../models/user");
const Booking = require("../models/booking");

const DAY_MS = 24 * 60 * 60 * 1000;

// Accepts only real YYYY-MM-DD dates ("2026-02-31" is refused).
const parseDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return null;
  const date = new Date(value);
  return !isNaN(date) && date.toISOString().slice(0, 10) === value ? date : null;
};

const countNights = (from, to) => {
  const checkIn = parseDate(from);
  const checkOut = parseDate(to);
  return checkIn && checkOut ? Math.round((checkOut - checkIn) / DAY_MS) : null;
};

exports.getIndex = async (req, res, next) => {
  try {
    const registeredHomes = await Home.findAll();
    res.render("store/home", {
      registeredHomes,
      pageTitle: "airbnb Home",
      currentPage: "index",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (err) {
    next(err);
  }
};

exports.getHomes = async (req, res, next) => {
  try {
    const registeredHomes = await Home.findAll();
    res.render("store/home", {
      registeredHomes,
      pageTitle: "Homes List",
      currentPage: "Home",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (err) {
    next(err);
  }
};

exports.getBookings = async (req, res, next) => {
  try {
    if (!req.isLoggedIn) {
      return res.redirect("/login");
    }
    const userId = req.session.user.id;
    const bookings = await Booking.findByGuestId(userId);
    res.render("store/bookings", {
      bookings,
      pageTitle: "My Bookings",
      currentPage: "bookings",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (err) {
    next(err);
  }
};

exports.getFavouriteList = async (req, res, next) => {
  try {
    const userId = req.session.user.id; // MySQL uses .id not ._id
    const favouriteHomes = await User.getFavourites(userId);
    res.render("store/favorite", {
      favouriteHomes,
      pageTitle: "My Favourites",
      currentPage: "favourites",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (err) {
    next(err);
  }
};

exports.postAddToFavourite = async (req, res, next) => {
  try {
    const homeId = req.body.id;
    const userId = req.session.user.id; // MySQL uses .id not ._id
    await User.addFavourite(userId, homeId);
    res.redirect("/favourites");
  } catch (err) {
    next(err);
  }
};

exports.postRemoveFromFavourite = async (req, res, next) => {
  try {
    const homeId = req.params.homeId;
    const userId = req.session.user.id; // MySQL uses .id not ._id
    await User.removeFavourite(userId, homeId);
    res.redirect("/favourites");
  } catch (err) {
    next(err);
  }
};

exports.getHomeDetails = async (req, res, next) => {
  try {
    const homeId = req.params.homeId;
    const home = await Home.findById(homeId);
    if (!home) {
      return res.redirect("/homes");
    }
    res.render("store/home-detail", {
      home,
      pageTitle: "Home Detail",
      currentPage: "Home",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (err) {
    next(err);
  }
};

exports.getBookingForm = async (req, res, next) => {
  try {
    const homeId = req.params.homeId;
    const home = await Home.findById(homeId);
    if (!home) {
      return res.redirect("/homes");
    }
    // Only the owner of this specific property cannot book it
    if (
      req.isLoggedIn &&
      req.session.user &&
      req.session.user.userType === "host" &&
      home.host_id == req.session.user.id
    ) {
      return res.redirect("/host/host-home-list");
    }
    res.render("store/reserve", {
      home,
      pageTitle: "Book Property",
      currentPage: "booking",
      isLoggedIn: req.isLoggedIn,
      user: req.session.user,
    });
  } catch (err) {
    next(err);
  }
};

exports.postBooking = async (req, res, next) => {
  try {
    if (!req.isLoggedIn) {
      return res.redirect("/login");
    }

    const { homeId, check_in_date, check_out_date } = req.body;
    const guestId = req.session.user.id;

    const home = await Home.findById(homeId);
    if (!home) {
      return res.status(404).send("Property not found");
    }

    // Only the owner of this specific property cannot book it
    if (
      req.session.user.userType === "host" &&
      home.host_id == req.session.user.id
    ) {
      return res.redirect("/host/host-home-list");
    }

    const nights = countNights(check_in_date, check_out_date);
    if (nights === null) {
      return res.status(400).send("Please choose valid check-in and check-out dates");
    }
    if (nights <= 0) {
      return res.status(400).send("Check-out date must be after check-in date");
    }
    // One day of slack, because the guest may be in an earlier time zone
    if (new Date(check_in_date) < Date.now() - 2 * DAY_MS) {
      return res.status(400).send("Check-in date is in the past");
    }

    const bookingId = await Booking.createIfFree({
      property_id: homeId,
      guest_id: guestId,
      check_in_date,
      check_out_date,
      total_price: nights * home.price,
      status: "confirmed",
    });
    if (!bookingId) {
      return res.render("store/reserve", {
        home,
        pageTitle: "Book Property",
        currentPage: "booking",
        isLoggedIn: req.isLoggedIn,
        user: req.session.user,
        errorMessage:
          "Sorry, this property is already booked for the selected dates. Please choose different dates.",
      });
    }

    res.redirect("/bookings");
  } catch (err) {
    next(err);
  }
};

exports.postCancelBooking = async (req, res, next) => {
  try {
    const bookingId = req.params.bookingId;
    await Booking.cancel(bookingId, req.session.user.id);
    res.redirect("/bookings");
  } catch (err) {
    next(err);
  }
};
