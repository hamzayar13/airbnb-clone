exports.pageNotFound = (req, res, next) => {
  res.status(404).render("404", {
    pageTitle: "Page Not Found",
    currentPage: "404",
    isLoggedIn: req.isLoggedIn,
    user: req.session.user,
  });
};

// Express recognises an error handler by its four arguments.
exports.serverError = (err, req, res, next) => {
  if (res.headersSent) return next(err);
  const status = err.code === "LIMIT_FILE_SIZE" ? 413 : err.status || 500;
  if (status >= 500) console.error(err);
  res
    .status(status)
    .send(status >= 500 ? "Something went wrong. Please try again." : err.message);
};
