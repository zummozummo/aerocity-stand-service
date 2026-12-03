import { useEffect, useRef, useState, type DragEvent } from 'react';
import {
  checkAllocation,
  getFlights,
  getStands,
  moveFlight,
  type AllocationConflicts,
  type Flight,
  type Stand,
} from './api';
import { formatBlock } from './time';

type Hover = { standId: string; free: boolean };

const byStart = (a: Flight, b: Flight) => Date.parse(a.blockStart) - Date.parse(b.blockStart);

// What a controller reads when the service says no, or does not answer.
function describeProblem(flight: Flight, standId: string, conflicts?: AllocationConflicts) {
  const back = `It is still on ${flight.standId}.`;
  if (!conflicts) return `${flight.flightNumber} could not move to ${standId}. ${back}`;
  const reasons = [
    ...conflicts.flightConflicts.map((f) => `flight ${f.flightNumber}`),
    ...conflicts.unavailabilities.map((u) => `closure on ${u.standId}: ${u.reason}`),
  ];
  return `${flight.flightNumber} cannot move to ${standId}: ${reasons.join('; ')}. ${back}`;
}

export function App() {
  const [stands, setStands] = useState<Stand[]>([]);
  const [flights, setFlights] = useState<Flight[]>([]);
  const [dragging, setDragging] = useState<Flight | null>(null);
  const [hover, setHover] = useState<Hover | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // Counts drags. A dry-run answer that arrives after its drag has ended is
  // ignored, so it cannot colour a stand after the controller has let go.
  const dragToken = useRef(0);

  useEffect(() => {
    void getStands().then(setStands);
    void getFlights().then(setFlights);
  }, []);

  // Drag and drop. While a flight is over a stand, ask the service whether the
  // stand is free so the column can turn green or red.
  function onDragOver(e: DragEvent, stand: Stand) {
    e.preventDefault();
    if (!dragging) return;
    const token = dragToken.current;
    void checkAllocation({
      standId: stand.id,
      blockStart: dragging.blockStart,
      blockEnd: dragging.blockEnd,
      excludeFlightId: dragging.id,
    }).then((c) => {
      if (token !== dragToken.current) return;
      setHover({ standId: stand.id, free: c.flightConflicts.length + c.unavailabilities.length === 0 });
    });
  }

  function endDrag() {
    dragToken.current += 1;
    setDragging(null);
    setHover(null);
  }

  function onDrop(e: DragEvent, stand: Stand) {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/plain');
    const flight = flights.find((f) => f.id === id);
    endDrag();
    if (flight) move(flight, stand.id);
  }

  // The Move menu, for controllers who work from the keyboard.
  function onMenuChange(flight: Flight, standId: string) {
    if (standId !== flight.standId) move(flight, standId);
  }

  // Shows the card on the new stand straight away. When the service answers,
  // the board holds what the service holds: the saved flight if it accepted the
  // move, or the card back on its old stand with the reason if it did not.
  function move(flight: Flight, standId: string) {
    const from = flight.standId;
    setProblem(null);
    setFlights((all) => all.map((f) => (f.id === flight.id ? { ...f, standId } : f)));
    void moveFlight(flight.id, standId).then((result) => {
      if (result.ok) {
        setFlights((all) => all.map((f) => (f.id === result.flight.id ? result.flight : f)));
        return;
      }
      setFlights((all) => all.map((f) => (f.id === flight.id ? { ...f, standId: from } : f)));
      setProblem(describeProblem(flight, standId, result.conflicts));
    });
  }

  return (
    <main>
      <h1>Aerocity stand board</h1>
      <p className="hint">Drag a flight to another stand, or use its Move menu. Times are airport local.</p>
      {problem && (
        <p role="alert" className="alert">
          {problem}
        </p>
      )}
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
                    dragToken.current += 1;
                    setDragging(f);
                  }}
                  onDragEnd={endDrag}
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
