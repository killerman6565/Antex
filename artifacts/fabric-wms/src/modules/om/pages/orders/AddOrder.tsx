import { useCreateOrder } from "@/modules/om/hooks/use-orders";
import { OrderForm } from "@/modules/om/components/orders/OrderForm";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useLocation } from "wouter";

export default function AddOrder() {
  const createMutation = useCreateOrder();
  const [, setLocation] = useLocation();

  const handleSubmit = (data: any) => {
    createMutation.mutate(data, {
      onSuccess: () => setLocation("/orders"),
    });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">
      <div>
        <h2 className="text-3xl font-display font-semibold text-foreground">Create New Order</h2>
        <p className="text-muted-foreground mt-1">Enter the details for the new production order.</p>
      </div>

      <Card className="shadow-md border-border/50">
        <CardHeader className="bg-secondary/20 border-b border-border/50 mb-6">
          <CardTitle className="font-display text-xl">Order Details</CardTitle>
        </CardHeader>
        <CardContent>
          <OrderForm
            onSubmit={handleSubmit}
            isPending={createMutation.isPending}
            submitLabel="Create Order"
          />
        </CardContent>
      </Card>
    </div>
  );
}
