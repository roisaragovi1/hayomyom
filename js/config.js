/* The one setting that comes from outside the app.
   googleClientId identifies this app to Google when the owner connects their calendar.
   It is a public identifier, not a password. It belongs to the client "Daily Life web"
   in the owner's Google Cloud project "life", and Google accepts it only from
   http://localhost:4173. While it is empty the calendar connection stays off. */
(function (DL) {
  'use strict';

  DL.config = {
    googleClientId: '142812646635-1ao1rbgil6pvv8qd6tgbqcipjmugbg7e.apps.googleusercontent.com',
  };
})(window.DL = window.DL || {});
