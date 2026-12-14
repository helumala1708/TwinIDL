/** TwinIDL: Twin in Digital Life. The only place the name and the mark are drawn. */
export const BRAND = 'TwinIDL';
export const Infinity_ = ({ size = 34 }: { size?: number }) => <svg className="infinity" width={size} height={size / 2} viewBox="0 0 64 32" aria-hidden="true"><path d="M32 16C26 7 21 4 15 4a12 12 0 1 0 0 24c6 0 11-3 17-12s11-12 17-12a12 12 0 1 1 0 24c-6 0-11-3-17-12Z" fill="none" stroke="currentColor" strokeWidth="5" strokeLinejoin="round" /></svg>;
export const Wordmark = () => <span className="twinidl" aria-label="TwinIDL">Twin<b>IDL</b></span>;
export const Logo = ({ full = false, size = 34 }: { full?: boolean; size?: number }) => <span className="logo"><Infinity_ size={size} /><span><Wordmark />{full && <small>TWIN IN DIGITAL LIFE</small>}</span></span>;
/** Two profiles, looking at each other. */
export const Profiles = () => <svg className="profiles" width="34" height="26" viewBox="0 0 34 26" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 25v-5c-1.500-1.600-2-3.800-2-6C1 7.500 5 3 10 3c3 0 4.800 1.800 4.800 4.800 0 1.200-.3 1.800-.3 2.600l1.700 3-1.600.8v2.300c0 1.200-.8 1.900-2 1.900h-2V25" /><path d="M31 25v-5c1.500-1.600 2-3.800 2-6 0-6.500-4-11-9-11-3 0-4.800 1.800-4.800 4.800 0 1.200.3 1.800.3 2.600l-1.700 3 1.600.8v2.300c0 1.200.8 1.900 2 1.900h2V25" /></svg>;
