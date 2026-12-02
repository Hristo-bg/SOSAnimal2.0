// Runs before every module. The toast, photo-zoom and dialog libraries create <style> elements at runtime;
// under the packaged app's `style-src 'nonce-…'` those need the per-launch nonce. Injected markup does not get one.
(function () {
  var meta = document.querySelector('meta[name="csp-nonce"]');
  var nonce = meta && meta.content;
  if (!nonce) return;
  var create = document.createElement.bind(document);
  document.createElement = function (tag, options) {
    var element = create(tag, options);
    if (String(tag).toLowerCase() === 'style') element.nonce = nonce;
    return element;
  };
})();
