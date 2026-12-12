import { useMemo } from "react";
import { useOrders } from "@/modules/om/hooks/use-orders";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Info, PieChart as PieChartIcon } from "lucide-react";
import { PieChart, Pie, Cell, ResponsiveContainer, Legend, Tooltip as RechartsTooltip } from "recharts";

export default function OtifReport() {
  const { data: orders = [], isLoading } = useOrders();

  const reportData = useMemo(() => {
    // Only consider closed/dispatched orders for strict historical OTIF, 
    // or all non-cancelled based on business logic. Usually it's against total due or delivered.
    // Assuming we calculate against all active/delivered orders to see current standing.
    const validOrders = orders.filter(o => o.status !== "Cancelled" && !(o as any).noDeliveryDate);
    
    const clientStats = validOrders.reduce((acc, order) => {
      if (!acc[order.client]) {
        acc[order.client] = { total: 0, otif: 0 };
      }
      acc[order.client].total++;
      if (order.isOnTimeFull) {
        acc[order.client].otif++;
      }
      return acc;
    }, {} as Record<string, { total: number, otif: number }>);

    return Object.entries(clientStats)
      .map(([client, stats]) => ({
        client,
        total: stats.total,
        otif: stats.otif,
        percentage: stats.total > 0 ? Math.round((stats.otif / stats.total) * 100) : 0
      }))
      .sort((a, b) => b.total - a.total); // Sort by volume
  }, [orders]);

  const globalStats = useMemo(() => {
    const total = reportData.reduce((sum, item) => sum + item.total, 0);
    const otif = reportData.reduce((sum, item) => sum + item.otif, 0);
    return {
      total,
      otif,
      percentage: total > 0 ? Math.round((otif / total) * 100) : 0
    };
  }, [reportData]);

  const pieData = [
    { name: "Achieved OTIF", value: globalStats.otif, color: "hsl(var(--status-dispatched))" },
    { name: "Missed Target", value: globalStats.total - globalStats.otif, color: "hsl(var(--status-laundry))" },
  ];

  if (isLoading) {
    return <div className="p-8 text-center text-muted-foreground animate-pulse">Loading report data...</div>;
  }

  return (
    <div className="space-y-6 max-w-6xl mx-auto pb-12">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-3xl font-display font-semibold text-foreground">OTIF Report</h2>
          <p className="text-muted-foreground mt-1 text-lg">On Time In Full performance analytics.</p>
        </div>
        
        <TooltipProvider>
          <Tooltip>
            <TooltipTrigger asChild>
              <div className="flex items-center gap-2 text-sm text-primary bg-primary/10 px-4 py-2 rounded-full cursor-help hover:bg-primary/20 transition-colors">
                <Info className="w-4 h-4" />
                Calculation Rules
              </div>
            </TooltipTrigger>
            <TooltipContent className="max-w-sm p-4 text-sm leading-relaxed shadow-md border-border">
              <p className="font-semibold mb-1">On Time In Full is achieved when:</p>
              <ul className="list-disc pl-4 space-y-1">
                <li>Dispatched Quantity &ge; Ordered Quantity</li>
                <li>Actual Dispatch Date &le; Expected Delivery Date</li>
              </ul>
            </TooltipContent>
          </Tooltip>
        </TooltipProvider>
      </div>

      <div className="grid md:grid-cols-3 gap-6">
        <Card className="md:col-span-1 shadow-md border-border/50 flex flex-col">
          <CardHeader>
            <CardTitle className="font-display flex items-center gap-2">
              <PieChartIcon className="w-5 h-5 text-primary" />
              Overall Performance
            </CardTitle>
            <CardDescription>Global OTIF success rate</CardDescription>
          </CardHeader>
          <CardContent className="flex-1 flex flex-col items-center justify-center min-h-[300px]">
            <div className="relative w-full h-full max-h-[250px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    innerRadius={70}
                    outerRadius={90}
                    paddingAngle={5}
                    dataKey="value"
                    stroke="none"
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <RechartsTooltip 
                    contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                  />
                  <Legend verticalAlign="bottom" height={36} iconType="circle" />
                </PieChart>
              </ResponsiveContainer>
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none pb-8">
                <span className="text-4xl font-display font-semibold text-foreground">{globalStats.percentage}%</span>
                <span className="text-xs text-muted-foreground">OTIF Rate</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card className="md:col-span-2 shadow-md border-border/50">
          <CardHeader>
            <CardTitle className="font-display">Client Breakdown</CardTitle>
            <CardDescription>OTIF statistics grouped by client</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="rounded-xl border overflow-hidden bg-background">
              <table className="w-full text-sm text-left">
                <thead className="bg-secondary/50 text-secondary-foreground font-medium  text-xs">
                  <tr>
                    <th className="px-4 py-4">Client</th>
                    <th className="px-4 py-4 text-right">Total Orders</th>
                    <th className="px-4 py-4 text-right">OTIF Achieved</th>
                    <th className="px-4 py-4 text-right">OTIF %</th>
                    <th className="px-4 py-4 w-32">Target Bar</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {reportData.map((row) => (
                    <tr key={row.client} className="hover:bg-muted/20 transition-colors">
                      <td className="px-4 py-3 font-semibold text-foreground">{row.client}</td>
                      <td className="px-4 py-3 text-right">{row.total}</td>
                      <td className="px-4 py-3 text-right font-medium text-green-600 dark:text-green-400">{row.otif}</td>
                      <td className="px-4 py-3 text-right font-semibold text-foreground">{row.percentage}%</td>
                      <td className="px-4 py-3">
                        <div className="w-full bg-secondary rounded-full h-2.5 overflow-hidden border border-border/50">
                          <div 
                            className={`h-2.5 rounded-full ${
                              row.percentage >= 90 ? 'bg-green-500' : 
                              row.percentage >= 75 ? 'bg-amber-500' : 'bg-red-500'
                            }`} 
                            style={{ width: `${row.percentage}%` }}
                          ></div>
                        </div>
                      </td>
                    </tr>
                  ))}
                  {reportData.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-muted-foreground">
                        No report data available.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
