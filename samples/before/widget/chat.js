const list = document.getElementById('messages');

async function openChat(details) {
  localStorage.setItem('participantToken', details.ParticipantToken);
  const session = connect.ChatSession.create({ chatDetails: details, type: 'CUSTOMER' });
  await session.connect();
  session.onMessage(({ data }) => {
    list.innerHTML += '<p>' + data.Content + '</p>';
  });
}

window.addEventListener('message', (e) => {
  if (e.data.type === 'open-chat') openChat(e.data.details);
});

window.parent.postMessage({ type: 'chat-ready' }, '*');

function openAgentDesktop(el) {
  connect.core.initCCP(el, { ccpUrl: 'https://harbor-health.awsapps.com/connect/ccp-v2', loginPopup: true });
}
