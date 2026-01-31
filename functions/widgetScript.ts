Deno.serve(async (req) => {
  const widgetCode = `
(function() {
  'use strict';
  
  const config = window.PeskoiConfig;
  if (!config || !config.clientId) {
    console.error('PeskoiConfig not found or missing clientId');
    return;
  }

  let sessionId = localStorage.getItem('peskoi_session_id');
  if (!sessionId) {
    sessionId = 'session_' + Date.now() + '_' + Math.random().toString(36).substring(7);
    localStorage.setItem('peskoi_session_id', sessionId);
  }

  // Behavior tracking for proactive engagement
  let pageLoadTime = Date.now();
  let hasEngaged = localStorage.getItem('peskoi_engaged_' + sessionId);
  let scrollDepth = 0;
  
  window.addEventListener('scroll', () => {
    const depth = (window.scrollY + window.innerHeight) / document.body.scrollHeight;
    scrollDepth = Math.max(scrollDepth, depth);
  });

  function checkProactiveEngagement() {
    if (hasEngaged) return;
    
    const timeOnPage = (Date.now() - pageLoadTime) / 1000;
    
    // Trigger after 30 seconds on page or 50% scroll
    if (timeOnPage > 30 || scrollDepth > 0.5) {
      triggerProactiveMessage();
      hasEngaged = true;
      localStorage.setItem('peskoi_engaged_' + sessionId, 'true');
    }
  }

  function triggerProactiveMessage() {
    if (!container.classList.contains('open') && messages.length === 0) {
      addMessage('assistant', "Hi! 👋 I noticed you're browsing. Need help finding the perfect service or booking an appointment?");
      
      // Subtle pulse animation on button
      button.style.animation = 'pulse 2s ease-in-out 3';
      setTimeout(() => { button.style.animation = ''; }, 6000);
    }
  }

  setInterval(checkProactiveEngagement, 5000);

  const styles = \`
    #peskoi-widget-button {
      position: fixed;
      bottom: 20px;
      right: 20px;
      width: 60px;
      height: 60px;
      border-radius: 50%;
      background: #000;
      border: 1px solid rgba(255,255,255,0.1);
      color: #fff;
      cursor: pointer;
      z-index: 9998;
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 24px;
      transition: all 0.3s ease;
    }
    #peskoi-widget-button:hover {
      background: #111;
      border-color: rgba(255,255,255,0.2);
    }
    #peskoi-widget-container {
      position: fixed;
      bottom: 90px;
      right: 20px;
      width: 90vw;
      max-width: 360px;
      height: 70vh;
      max-height: 500px;
      background: #000;
      border: 1px solid rgba(255,255,255,0.08);
      z-index: 9999;
      display: none;
      flex-direction: column;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    @media (max-width: 640px) {
      #peskoi-widget-container {
        bottom: 80px;
        right: 10px;
        left: 10px;
        width: calc(100vw - 20px);
      }
      #peskoi-widget-button {
        bottom: 10px;
        right: 10px;
      }
    }
    #peskoi-widget-container.open {
      display: flex;
    }
    #peskoi-header {
      padding: 16px;
      border-bottom: 1px solid rgba(255,255,255,0.08);
      color: #fff;
      font-size: 14px;
      font-weight: 500;
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    #peskoi-close {
      cursor: pointer;
      color: rgba(255,255,255,0.4);
      font-size: 20px;
    }
    #peskoi-messages {
      flex: 1;
      overflow-y: auto;
      padding: 16px;
    }
    .peskoi-message {
      margin-bottom: 12px;
      font-size: 13px;
      line-height: 1.5;
    }
    .peskoi-message.user {
      text-align: right;
    }
    .peskoi-message.user .peskoi-bubble {
      background: #fff;
      color: #000;
      display: inline-block;
      padding: 8px 12px;
      border-radius: 12px;
      max-width: 80%;
    }
    .peskoi-message.assistant .peskoi-bubble {
      background: rgba(255,255,255,0.05);
      color: rgba(255,255,255,0.8);
      display: inline-block;
      padding: 8px 12px;
      border-radius: 12px;
      max-width: 80%;
    }
    #peskoi-input-area {
      padding: 16px;
      border-top: 1px solid rgba(255,255,255,0.08);
      display: flex;
      gap: 8px;
    }
    #peskoi-input {
      flex: 1;
      background: transparent;
      border: 1px solid rgba(255,255,255,0.08);
      color: #fff;
      padding: 10px;
      font-size: 13px;
      outline: none;
    }
    #peskoi-send {
      background: #fff;
      color: #000;
      border: none;
      padding: 10px 16px;
      cursor: pointer;
      font-size: 13px;
      font-weight: 500;
    }
    #peskoi-send:disabled {
      opacity: 0.5;
      cursor: not-allowed;
    }
    .peskoi-service-card {
      background: rgba(255,255,255,0.03);
      border: 1px solid rgba(255,255,255,0.08);
      padding: 12px;
      margin: 8px 0;
      cursor: pointer;
      transition: all 0.2s;
    }
    .peskoi-service-card:hover {
      background: rgba(255,255,255,0.06);
      border-color: rgba(255,255,255,0.15);
    }
    .peskoi-service-name {
      color: rgba(255,255,255,0.9);
      font-size: 13px;
      font-weight: 500;
      margin-bottom: 4px;
    }
    .peskoi-service-price {
      color: rgba(255,255,255,0.5);
      font-size: 11px;
    }
    @keyframes pulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.1); }
    }
  \`;

  const styleSheet = document.createElement('style');
  styleSheet.textContent = styles;
  document.head.appendChild(styleSheet);

  const container = document.createElement('div');
  container.id = 'peskoi-widget-container';
  container.innerHTML = \`
    <div id="peskoi-header">
      <span>AI Concierge</span>
      <span id="peskoi-close">×</span>
    </div>
    <div id="peskoi-messages"></div>
    <div id="peskoi-input-area">
      <input id="peskoi-input" type="text" placeholder="Type your message..." />
      <button id="peskoi-send">Send</button>
    </div>
  \`;

  const button = document.createElement('button');
  button.id = 'peskoi-widget-button';
  button.innerHTML = '💬';

  document.body.appendChild(container);
  document.body.appendChild(button);

  let messages = [];

  const messagesEl = document.getElementById('peskoi-messages');
  const inputEl = document.getElementById('peskoi-input');
  const sendBtn = document.getElementById('peskoi-send');

  button.addEventListener('click', () => {
    container.classList.toggle('open');
    if (container.classList.contains('open')) {
      inputEl.focus();
      if (messages.length === 0) {
        addMessage('assistant', 'Hello! How can I help you today? I can help you book an appointment or answer any questions.');
      } else {
        hasEngaged = true;
        localStorage.setItem('peskoi_engaged_' + sessionId, 'true');
      }
    }
  });

  document.getElementById('peskoi-close').addEventListener('click', () => {
    container.classList.remove('open');
  });

  function addMessage(role, content, data) {
    messages.push({ role, content, data });
    const messageEl = document.createElement('div');
    messageEl.className = \`peskoi-message \${role}\`;
    
    let bubbleContent = content;
    
    // Render booking flow UI
    if (data?.booking_flow) {
      const flow = data.booking_flow;
      if (flow.step === 'select_service' && flow.services) {
        bubbleContent += '<div style="margin-top: 12px;">';
        flow.services.forEach(service => {
          bubbleContent += \`
            <div class="peskoi-service-card" onclick="selectService('\${service.name}', \${service.price})">
              <div class="peskoi-service-name">\${service.name}</div>
              <div class="peskoi-service-price">$\${service.price}</div>
            </div>
          \`;
        });
        bubbleContent += '</div>';
      }
    }
    
    // Render upsell suggestions subtly
    if (data?.upsell_suggestions && messages.length > 4) {
      bubbleContent += '<div style="margin-top: 8px; font-size: 11px; color: rgba(255,255,255,0.4);">Popular additions: ';
      bubbleContent += data.upsell_suggestions.map(s => \`\${s.name} ($\${s.price})\`).join(', ');
      bubbleContent += '</div>';
    }
    
    messageEl.innerHTML = \`<div class="peskoi-bubble">\${bubbleContent}</div>\`;
    messagesEl.appendChild(messageEl);
    messagesEl.scrollTop = messagesEl.scrollHeight;
  }
  
  window.selectService = function(name, price) {
    inputEl.value = \`I'd like to book \${name}\`;
    sendMessage();
  };

  async function sendMessage() {
    const message = inputEl.value.trim();
    if (!message) return;

    addMessage('user', message);
    inputEl.value = '';
    sendBtn.disabled = true;

    try {
      const response = await fetch(config.apiUrl + '/widgetChat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          widget_client_id: config.clientId,
          session_id: sessionId,
          message: message
        })
      });

      const data = await response.json();
      if (data.success) {
        addMessage('assistant', data.message, data);
      } else {
        addMessage('assistant', 'Sorry, something went wrong. Please try again.');
      }
    } catch (error) {
      console.error('Chat error:', error);
      addMessage('assistant', 'Connection error. Please check back later.');
    } finally {
      sendBtn.disabled = false;
    }
  }

  sendBtn.addEventListener('click', sendMessage);
  inputEl.addEventListener('keypress', (e) => {
    if (e.key === 'Enter') {
      sendMessage();
    }
  });

})();
`;

  return new Response(widgetCode, {
    headers: {
      'Content-Type': 'application/javascript',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600'
    }
  });
});