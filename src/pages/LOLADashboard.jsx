
import React, { useState, useEffect } from 'react';
import { LineChart, Line, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { Loader2 } from 'lucide-react';

// Mock Component for Dashboard
export default function LOLADashboard() {
    const [stats, setStats] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        // Mock fetch
        setTimeout(() => {
            setStats({
                totalConversations: 1240,
                totalBookings: 85,
                activeConversations: 3,
                avgResponseTime: 450,
                conversionRate: 6.8
            });
            setLoading(false);
        }, 1000);
    }, []);

    if (loading) {
        return (
            <div className="min-h-screen bg-gray-50 flex items-center justify-center">
                <div className="text-center">
                    <Loader2 className="w-12 h-12 animate-spin text-black mx-auto" />
                    <p className="mt-4 text-gray-600">Loading LOLA dashboard...</p>
                </div>
            </div>
        );
    }

    const avgResponseTime = Math.round(stats?.avgResponseTime || 0);

    return (
        <div className="min-h-screen bg-gray-50 p-8">
            {/* Header */}
            <div className="mb-8">
                <h1 className="text-4xl font-bold mb-2">LOLA™ Command Center</h1>
                <p className="text-gray-600">Real-time performance monitoring</p>
            </div>

            {/* Key Metrics */}
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
                <MetricCard
                    title="Total Conversations"
                    value={stats?.totalConversations || 0}
                    icon="💬"
                    change="+12% vs yesterday"
                />
                <MetricCard
                    title="Bookings"
                    value={stats?.totalBookings || 0}
                    icon="📅"
                    change={`${stats.conversionRate}% conversion`}
                />
                <MetricCard
                    title="Active Now"
                    value={stats?.activeConversations || 0}
                    icon="🟢"
                    change="Live conversations"
                />
                <MetricCard
                    title="Avg Response Time"
                    value={`${avgResponseTime}ms`}
                    icon="⚡"
                    change="Lightning fast"
                />
            </div>

            {/* Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
                <div className="bg-white rounded-lg shadow p-6">
                    <h3 className="text-lg font-semibold mb-4">Conversion Funnel</h3>
                    <ResponsiveContainer width="100%" height={300}>
                        <BarChart data={[
                            { stage: 'Conversations', count: stats?.totalConversations || 0 },
                            { stage: 'Qualified', count: Math.round((stats?.totalConversations || 0) * 0.7) },
                            { stage: 'Bookings', count: stats?.totalBookings || 0 }
                        ]}>
                            <CartesianGrid strokeDasharray="3 3" />
                            <XAxis dataKey="stage" />
                            <YAxis />
                            <Tooltip />
                            <Bar dataKey="count" fill="#000" />
                        </BarChart>
                    </ResponsiveContainer>
                </div>
            </div>
        </div>
    );
}

function MetricCard({ title, value, icon, change }) {
    return (
        <div className="bg-white rounded-lg shadow p-6">
            <div className="flex items-center justify-between mb-2">
                <span className="text-2xl">{icon}</span>
                <span className="text-sm text-green-600 font-medium">{change}</span>
            </div>
            <div className="text-3xl font-bold mb-1">{value}</div>
            <div className="text-sm text-gray-600">{title}</div>
        </div>
    );
}
