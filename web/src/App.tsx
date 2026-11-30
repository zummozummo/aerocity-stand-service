import { useEffect, useState, type DragEvent } from 'react';
import { checkAllocation, getFlights, getStands, moveFlight, type Flight, type Stand } from './api';
import { formatBlock } from './time';

type Hover = { standId: string; free: boolean };

const byStart = (a: Flight, b: Flight) => Date.parse(a.blockStart) - Date.parse(b.blockStart);

export function App() {
  const [stands, setStands] = useState<Stand[]>([]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [dragging, setDragging] = useState<Flight | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);

  useEffect(() => {
    void getStands().then(setStands);
    void getFlights().then(setFlights);
  }, []);

  // Drag and drop. While a flight is over a stand, ask the service whether the
  // stand is free so the column can turn green or red.
  function onDragOver(e: DragEvent, stand: Stand) {
    e.preventDefault();
    if (!dragging) return;
    void checkAllocation({
      standId: stand.id,
      blockStart: dragging.blockStart,
      blockEnd: dragging.blockEnd,
      excludeFlightId: dragging.id,
    }).then((c) =>
      setHover({ standId: stand.id, free: c.flightConflicts.length + c.unavailabilities.length === 0 }),
    );
  }

  function onDrop(e: DragEvent, stand: Stand) {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    // Put the card where the controller dropped it straight away.
    setFlights((all) => all.map((f) => (f.id === id ? { ...f, standId: stand.id } : f)));
    void moveFlight(id, stand.id);
    setDragging(null);
    setHover(null);
  }

  // The Move menu, for controllers who work from the keyboard.
  function onMenuChange(flight: Flight, standId: string) {
    if (standId === flight.standId) return;
    setFlights((all) => all.map((f) => (f.id === flight.id ? { ...f, standId } : f)));
    void moveFlight(flight.id, standId).then((saved) =>
      setFlights((all) => all.map((f) => (f.id === saved.id ? saved : f))),
    );
  }

  return (
    <main>
      <h1>Aerocity stand board</h1>
      <p className="hint">Drag a flight to another stand, or use its Move menu. Times are airport local.</p>
      <div className="board">
        {stands.map((stand) => (
          <section
            key={stand.id}
            aria-label={`Stand ${stand.id}`}
            className={hover?.standId === stand.id ? (hover.free ? 'stand free' : 'stand taken') : 'stand'}
            onDragOver={(e) => onDragOver(e, stand)}
            onDrop={(e) => onDrop(e, stand)}
          >
            <h2>{stand.id}</h2>
            {flights
              .filter((f) => f.standId === stand.id)
              .sort(byStart)
              .map((f) => (
                <article
                  key={f.id}
                  aria-label={f.flightNumber}
                  className={`flight ${f.flightType}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData('text/plain', f.id);
                    setDragging(f);
                  }}
                  onDragEnd={() => {
                    setDragging(null);
                    setHover(null);
                  }}
                >
                  <strong>{f.flightNumber}</strong> <span className="type">{f.flightType}</span>
                  <div className="times">{formatBlock(f.blockStart, f.blockEnd)}</div>
                  <select
                    aria-label={`Move ${f.flightNumber} to`}
                    value={f.standId}
                    onChange={(e) => onMenuChange(f, e.target.value)}
                  >
                    {stands.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.id}
                      </option>
                    ))}
                  </select>
                </article>
              ))}
          </section>
        ))}
      </div>
    </main>
  );
}
