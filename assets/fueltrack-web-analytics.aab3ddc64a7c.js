(() => {
  const origin = "https://k-kostin.github.io";
  const path = "/fueltrack-site/";
  if (location.origin !== origin || ![path, path + 'index.html'].includes(location.pathname)) return;
  if (location.origin === "https://fueltrack-counter.pages.dev") return;
  if (navigator.globalPrivacyControl || navigator.doNotTrack === '1' || window.doNotTrack === '1') return;
  if (document.getElementById('fueltrack-web-analytics')) return;
  const frame = document.createElement('iframe');
  frame.id = 'fueltrack-web-analytics';
  frame.src = "https://fueltrack-counter.pages.dev/web-analytics.html";
  frame.setAttribute('sandbox', "allow-scripts allow-same-origin");
  frame.setAttribute('aria-hidden', 'true');
  frame.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'");
  frame.referrerPolicy = 'no-referrer';
  frame.title = 'Статистика посещений';
  frame.hidden = true;
  frame.tabIndex = -1;
  document.body.append(frame);
})();
