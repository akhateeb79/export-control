import { useEffect, useRef, useState } from 'react';
import { apiFetch } from '../lib/api';

export default function CountryCombobox({ value, onChange, required = false, placeholder = 'Search country by name or code' }) {
  const [query, setQuery] = useState(value || '');
  const [countries, setCountries] = useState([]);
  const [selected, setSelected] = useState(null);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const rootRef = useRef(null);

  useEffect(() => {
    if (!value || selected?.code === value) return;
    setSelected(null);
    setQuery(value);
  }, [value, selected?.code]);

  // Auto-resolve: if initial value is a country name (not a 2-letter ISO code),
  // fetch the best match and fire onChange(code) so the payload has the ISO code
  // even if the user never interacts with this field.
  useEffect(() => {
    const initial = (value || '').trim();
    if (!initial || initial.length === 2) return; // already ISO or empty
    apiFetch(`/api/v1/reference/countries?q=${encodeURIComponent(initial)}&limit=1`)
      .then((result) => {
        const match = result.countries?.[0];
        if (!match) return;
        setSelected(match);
        setQuery(`${match.name_en} (${match.code})`);
        onChange(match.code);
      })
      .catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // intentionally empty — run once on mount only

  useEffect(() => {
    if (!query.trim()) { setCountries([]); return; }
    const timer = window.setTimeout(() => {
      apiFetch(`/api/v1/reference/countries?q=${encodeURIComponent(query.trim())}&limit=12`)
        .then((result) => {
          setCountries(result.countries || []);
          setError('');
        })
        .catch((requestError) => setError(requestError.message));
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    function close(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  function choose(country) {
    setSelected(country);
    setQuery(`${country.name_en} (${country.code})`);
    setCountries([]);
    setOpen(false);
    onChange(country.code);
  }

  function edit(event) {
    setSelected(null);
    setQuery(event.target.value);
    setOpen(true);
    onChange('');
  }

  return (
    <div className="country-combobox" ref={rootRef}>
      <input
        className="field"
        required={required}
        value={query}
        onChange={edit}
        onFocus={() => setOpen(true)}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={open}
        aria-autocomplete="list"
        aria-controls="country-suggestions"
      />
      {open && countries.length > 0 && (
        <div className="country-suggestions" id="country-suggestions" role="listbox">
          {countries.map((country) => (
            <button type="button" key={country.code} role="option" onClick={() => choose(country)}>
              <span><strong>{country.name_en}</strong>{country.name_ar && <small dir="rtl">{country.name_ar}</small>}</span>
              <span className="country-option-code">{country.code}</span>
            </button>
          ))}
        </div>
      )}
      {open && !countries.length && query.trim() && !error && <p className="combobox-hint">No matching active country found.</p>}
      {error && <p className="combobox-hint">{error}</p>}
      {selected && <small className="combobox-selected">Saved as ISO country code: {selected.code}</small>}
    </div>
  );
}