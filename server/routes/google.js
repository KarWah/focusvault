// Route module: Google Calendar integration (implemented in server/google/).
module.exports = function register(app) {
  require('../google')(app);
};
