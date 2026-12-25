// External Module
const express = require("express");
const storeRouter = express.Router();

// Local Module
const storeController = require("../controllers/storeController");

// Send visitors who are not logged in to the login page
const requireLogin = (req, res, next) => {
  if (!req.isLoggedIn) {
    return res.redirect("/login");
  }
  next();
};

storeRouter.get("/", requireLogin, storeController.getIndex);
storeRouter.get("/homes", storeController.getHomes);
storeRouter.get("/bookings", requireLogin, storeController.getBookings);
storeRouter.get("/favourites", requireLogin, storeController.getFavouriteList);

storeRouter.get("/homes/:homeId", storeController.getHomeDetails);
storeRouter.get("/reserve/:homeId", storeController.getBookingForm);
storeRouter.post("/reserve", requireLogin, storeController.postBooking);
storeRouter.post(
  "/cancel-booking/:bookingId",
  requireLogin,
  storeController.postCancelBooking,
);

storeRouter.post("/favourites", requireLogin, storeController.postAddToFavourite);
storeRouter.post(
  "/favourites/delete/:homeId",
  requireLogin,
  storeController.postRemoveFromFavourite,
);

module.exports = storeRouter;
