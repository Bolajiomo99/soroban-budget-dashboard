// Shows the parts of 404.html that need JavaScript: a Back button, and an offer to open an address
// such as /owner/repo as a data source. It is a file of its own because the page's
// Content-Security-Policy (vercel.json) allows scripts only from this site.
(function () {
  var back = document.getElementById('go-back');
  if (back && window.history.length > 1) {
    back.hidden = false;
    document.getElementById('back-hint').hidden = true;
    back.addEventListener('click', function () { window.history.back(); });
  }

  // GitHub's rules for names: an owner has letters, digits and single hyphens, a repository also
  // dots and underscores. The site's own folders are not owners.
  var match = /^\/([A-Za-z0-9](?:-?[A-Za-z0-9]){0,38})\/([A-Za-z0-9_.-]{1,100})\/?$/.exec(window.location.pathname);
  if (!match || match[1] === 'assets' || match[1] === 'histories' || match[2] === '.' || match[2] === '..') return;
  var repository = match[1] + '/' + match[2];
  document.getElementById('repository-name').textContent = repository;
  document.getElementById('repository-link').href = '/?source=' + encodeURIComponent(repository);
  document.getElementById('open-repository').hidden = false;
})();
