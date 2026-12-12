import CutCapacity from "@/components/cut-capacity";

export default function Capacity() {
  return (
    <div className="p-4 md:p-6">
      <h1 className="mb-1 text-xl font-semibold">Stock capacity</h1>
      <p className="mb-5 max-w-3xl text-sm text-gray-600">
        What can be cut and made now from fabric already on hand and on order. Use it to offer a customer more units against
        stock, then email the figures straight to them.
      </p>
      <CutCapacity />
    </div>
  );
}
