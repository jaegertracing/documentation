// Docsy runs PostCSS on production CSS only when the site has this file, and
// without that step the CSS loses its vendor prefixes.
module.exports = {
  plugins: {
    autoprefixer: {},
  },
};
