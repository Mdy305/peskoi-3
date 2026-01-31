import { ShapedResponse, formatForStreaming } from './responseShaper.ts';

export interface StreamingConfig {
  enableStreaming: boolean;
  chunkDelay: number; // ms between chunks
  maxLatency: number; // ms before sending partial
  ttsProvider: 'native' | 'azure' | 'elevenlabs';
  ttsVoice: string;
}

export const DEFAULT_CONFIG: StreamingConfig = {
  enableStreaming: true,
  chunkDelay: 50,
  maxLatency: 500,
  ttsProvider: 'native',
  ttsVoice: 'en-US-Neural'
};

export async function* streamResponse(
  response: ShapedResponse,
  config: StreamingConfig = DEFAULT_CONFIG
): AsyncGenerator<StreamChunk, void, unknown> {
  
  const startTime = Date.now();
  
  // Send immediate "thinking" indicator
  yield {
    type: 'status',
    content: 'processing',
    timestamp: Date.now()
  };
  
  // Split response into chunks
  const chunks = formatForStreaming(response, 50);
  
  // Stream speech chunks with TTS
  for (let i = 0; i < chunks.length; i++) {
    const chunk = chunks[i];
    
    // Check if we've exceeded max latency on first chunk
    if (i === 0 && Date.now() - startTime > config.maxLatency) {
      yield {
        type: 'partial',
        content: 'Working on that...',
        timestamp: Date.now()
      };
    }
    
    // Generate TTS for this chunk
    const audioChunk = await generateTTS(chunk, config);
    
    yield {
      type: 'speech',
      content: chunk,
      audio: audioChunk,
      timestamp: Date.now(),
      isFinal: i === chunks.length - 1
    };
    
    // Delay between chunks for natural pacing
    if (i < chunks.length - 1) {
      await delay(config.chunkDelay);
    }
  }
  
  // Send display content (full text)
  yield {
    type: 'display',
    content: response.display,
    timestamp: Date.now()
  };
  
  // Send actions
  if (response.actions.length > 0) {
    yield {
      type: 'actions',
      content: response.actions,
      timestamp: Date.now()
    };
  }
  
  // Final completion marker
  yield {
    type: 'complete',
    content: null,
    timestamp: Date.now()
  };
}

export interface StreamChunk {
  type: 'status' | 'partial' | 'speech' | 'display' | 'actions' | 'complete';
  content: any;
  audio?: string; // base64 audio data
  timestamp: number;
  isFinal?: boolean;
}

async function generateTTS(
  text: string,
  config: StreamingConfig
): Promise<string | null> {
  
  if (config.ttsProvider === 'native') {
    // Native browser TTS via Speech Synthesis API (handled client-side)
    // Return null to signal client should use native TTS
    return null;
  }
  
  // Azure/ElevenLabs TTS would go here
  // For now, return null (client-side TTS)
  return null;
}

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}

export function createStreamingResponse(
  generator: AsyncGenerator<StreamChunk, void, unknown>
): Response {
  
  const encoder = new TextEncoder();
  
  const stream = new ReadableStream({
    async start(controller) {
      try {
        for await (const chunk of generator) {
          const data = JSON.stringify(chunk);
          const message = `data: ${data}\n\n`;
          controller.enqueue(encoder.encode(message));
        }
        controller.close();
      } catch (error) {
        controller.error(error);
      }
    }
  });
  
  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive'
    }
  });
}

export async function generatePartialResponse(
  intent: string,
  context: any
): Promise<string> {
  
  // Generate quick partial while full response is being prepared
  const partials: Record<string, string> = {
    booking: 'Checking availability...',
    status: 'Reviewing your schedule...',
    conversations: 'Opening messages...',
    calls: 'Checking call history...',
    diagnostics: 'Running diagnostics...',
    customers: 'Loading customer data...',
    team: 'Checking team status...',
    services: 'Reviewing services...'
  };
  
  return partials[intent] || 'Processing...';
}