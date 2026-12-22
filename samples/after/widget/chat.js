const list = document.getElementById('messages');
const status = document.getElementById('chat-status');
const ALLOWED = ['https://members.example.com'];

export async function openChat(details) {
  const session = connect.ChatSession.create({ chatDetails: details, type: 'CUSTOMER' });
  session.onMessage(({ data }) => {
    const p = document.createElement('p');
    p.textContent = data.Content;
    list.append(p);
  });
  session.onConnectionBroken(() => { status.textContent = 'Connection lost. Trying again.'; });
  session.onEnded(() => { status.textContent = 'This chat has ended.'; });
  await session.connect();
}

window.addEventListener('message', (e) => {
  if (!ALLOWED.includes(e.origin)) return;
  if (e.data.type === 'open-chat') openChat(e.data.details);
});
