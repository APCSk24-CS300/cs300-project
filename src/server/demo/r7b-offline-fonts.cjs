// Next's local font-response fixture prevents Google Fonts requests in the demo.
module.exports = new Proxy({}, {
  get(_responses, url) {
    if (typeof url !== "string") return undefined;
    if (url.startsWith("https://fonts.googleapis.com/css2?family=Geist+Mono:")) {
      return "@font-face { font-family: 'Geist Mono'; src: local('Consolas'); }";
    }
    if (url.startsWith("https://fonts.googleapis.com/css2?family=Geist:")) {
      return "@font-face { font-family: 'Geist'; src: local('Arial'); }";
    }
    return undefined;
  },
});
