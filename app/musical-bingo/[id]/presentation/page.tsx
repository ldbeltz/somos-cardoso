import { Suspense } from "react";
import { Loading } from "@/components/shell";
import { BingoRoomPage } from "../room";
import "../../bingo.css";

type PageProps = { params: Promise<{ id: string }> };
async function PresentationContent({ params }: PageProps) {
  const { id } = await params;
  return <BingoRoomPage key={id} id={id} presentation />;
}
export default function Page({ params }: PageProps) {
  return (
    <Suspense fallback={<Loading />}>
      <PresentationContent params={params} />
    </Suspense>
  );
}
