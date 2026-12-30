declare module 'soundfont-player' {
  interface SoundfontInstrument {
    play(note: number, when?: number, options?: { duration?: number; gain?: number }): AudioBufferSourceNode;
  }
  const Soundfont: {
    instrument(context: AudioContext, name: string, options?: { soundfont?: string; destination?: AudioNode }): Promise<SoundfontInstrument>;
  };
  export default Soundfont;
}
