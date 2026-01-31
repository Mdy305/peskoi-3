// LOLA™ Conversation Manager
// Persistence and context management for voice conversations

interface ConversationMessage {
    conversation_id: string;
    user_id: string;
    merchant_id: string;
    role: 'user' | 'assistant' | 'system';
    content: string;
    metadata?: Record<string, any>;
    sent_at: string;
}

/**
 * Load conversation history from database
 */
export async function loadConversationHistory(
    base44: any,
    conversationId: string,
    userId: string,
    limit: number = 20
): Promise<Array<{ role: string; content: string }>> {
    try {
        const user = await base44.auth.me();

        if (!user?.square_merchant_id) {
            console.warn('[ConversationManager] No merchant ID found');
            return [];
        }

        const messages = await base44.entities.ConversationMessage.filter(
            {
                conversation_id: conversationId,
                merchant_id: user.square_merchant_id
            },
            '-sent_at', // Order by sent_at descending
            limit
        );

        // Reverse to get chronological order (oldest first)
        return messages.reverse().map((m: any) => ({
            role: m.role || (m.direction === 'inbound' ? 'user' : 'assistant'),
            content: m.content
        }));
    } catch (error) {
        console.error('[ConversationManager] Failed to load history:', error);
        return [];
    }
}

/**
 * Save user message to database
 */
export async function saveUserMessage(
    base44: any,
    conversationId: string,
    userId: string,
    text: string,
    metadata?: Record<string, any>
): Promise<void> {
    try {
        const user = await base44.auth.me();

        if (!user?.square_merchant_id) {
            console.warn('[ConversationManager] No merchant ID, skipping save');
            return;
        }

        await base44.entities.ConversationMessage.create({
            conversation_id: conversationId,
            user_id: userId,
            merchant_id: user.square_merchant_id,
            role: 'user',
            content: text,
            direction: 'inbound',
            channel: 'voice',
            sent_at: new Date().toISOString(),
            metadata: metadata || {}
        });
    } catch (error) {
        console.error('[ConversationManager] Failed to save user message:', error);
        // Don't throw - conversation should continue even if save fails
    }
}

/**
 * Save assistant response to database
 */
export async function saveAssistantMessage(
    base44: any,
    conversationId: string,
    userId: string,
    response: string,
    metadata?: Record<string, any>
): Promise<void> {
    try {
        const user = await base44.auth.me();

        if (!user?.square_merchant_id) {
            console.warn('[ConversationManager] No merchant ID, skipping save');
            return;
        }

        await base44.entities.ConversationMessage.create({
            conversation_id: conversationId,
            user_id: userId,
            merchant_id: user.square_merchant_id,
            role: 'assistant',
            content: response,
            direction: 'outbound',
            channel: 'voice',
            sent_at: new Date().toISOString(),
            metadata: metadata || {}
        });
    } catch (error) {
        console.error('[ConversationManager] Failed to save assistant message:', error);
        // Don't throw - conversation should continue even if save fails
    }
}

/**
 * Generate conversation ID if not provided
 */
export function generateConversationId(userId: string): string {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substr(2, 9);
    return `voice_${userId}_${timestamp}_${random}`;
}

/**
 * Clean up old conversations (for periodic maintenance)
 */
export async function cleanupOldConversations(
    base44: any,
    daysToKeep: number = 30
): Promise<{ deleted: number }> {
    try {
        const user = await base44.auth.me();

        if (!user?.square_merchant_id) {
            return { deleted: 0 };
        }

        const cutoffDate = new Date();
        cutoffDate.setDate(cutoffDate.getDate() - daysToKeep);

        // Find old conversations
        const oldMessages = await base44.entities.ConversationMessage.filter({
            merchant_id: user.square_merchant_id,
            sent_at__lt: cutoffDate.toISOString()
        });

        // Delete them
        let deleted = 0;
        for (const msg of oldMessages) {
            await base44.entities.ConversationMessage.delete(msg.id);
            deleted++;
        }

        console.log(`[ConversationManager] Cleaned up ${deleted} old messages`);
        return { deleted };
    } catch (error) {
        console.error('[ConversationManager] Cleanup failed:', error);
        return { deleted: 0 };
    }
}

/**
 * Get conversation metadata (message count, last activity)
 */
export async function getConversationMetadata(
    base44: any,
    conversationId: string
): Promise<{ messageCount: number; lastActivity: string | null }> {
    try {
        const user = await base44.auth.me();

        if (!user?.square_merchant_id) {
            return { messageCount: 0, lastActivity: null };
        }

        const messages = await base44.entities.ConversationMessage.filter({
            conversation_id: conversationId,
            merchant_id: user.square_merchant_id
        });

        const messageCount = messages.length;
        const lastActivity = messages.length > 0
            ? messages[messages.length - 1].sent_at
            : null;

        return { messageCount, lastActivity };
    } catch (error) {
        console.error('[ConversationManager] Failed to get metadata:', error);
        return { messageCount: 0, lastActivity: null };
    }
}
