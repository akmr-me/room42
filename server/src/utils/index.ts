export function extractTransportOptions(
  transport:
    | {
        id: string;
        iceParameters: any;
        iceCandidates: any;
        dtlsParameters: any;
      }
    | null
    | undefined
) {
  if (!transport) return null;
  const { id, iceParameters, iceCandidates, dtlsParameters } = transport;
  return { id, iceParameters, iceCandidates, dtlsParameters };
}
