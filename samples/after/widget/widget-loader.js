window.amazon_connect = window.amazon_connect || function () {
  (window.amazon_connect.ac = window.amazon_connect.ac || []).push(arguments);
};
amazon_connect('styles', { iconType: 'CHAT' });
amazon_connect('snippetId', 'sample-snippet');
amazon_connect('authenticate', (callback) => {
  fetch('/chat/token', { method: 'POST', credentials: 'same-origin', signal: AbortSignal.timeout(5000) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error('token refused'))))
    .then((d) => callback(d.token))
    .catch(() => {
      document.getElementById('chat-status').textContent =
        'Chat is not available now. Please call the number on the back of your card.';
    });
});
