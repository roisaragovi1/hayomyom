/* The one setting that comes from outside the app.
   googleClientId identifies this app to Google when the owner connects their calendar.
   It is a public identifier, not a password. It belongs to the client "Daily Life web"
   in the owner's Google Cloud project, and Google accepts it only from the two addresses
   the app is served at: http://localhost:4173 and https://roisaragovi1.github.io.
   The project is in testing mode, so only the Google account its owner listed can
   connect a calendar. While it is empty the calendar connection stays off. */
(function (DL) {
  'use strict';

  DL.config = {
    googleClientId: '142812646635-1ao1rbgil6pvv8qd6tgbqcipjmugbg7e.apps.googleusercontent.com',
  };
})(window.DL = window.DL || {});
