package match

import "sync"

// Registry maps invite codes to match ids. Nakama OSS runs on a single node, so an
// in-memory map shared by the RPCs and match handlers of this plugin is enough.
type Registry struct {
	mu    sync.Mutex
	codes map[string]string
}

// NewRegistry returns an empty registry.
func NewRegistry() *Registry {
	return &Registry{codes: map[string]string{}}
}

// Reserve claims a code with no match id yet. It reports false if the code is taken.
func (r *Registry) Reserve(code string) bool {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, ok := r.codes[code]; ok {
		return false
	}
	r.codes[code] = ""
	return true
}

// Put sets the match id for a code.
func (r *Registry) Put(code, matchID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	r.codes[code] = matchID
}

// Get returns the match id for a code; reserved codes without a match are not found.
func (r *Registry) Get(code string) (string, bool) {
	r.mu.Lock()
	defer r.mu.Unlock()
	id, ok := r.codes[code]
	return id, ok && id != ""
}

// Remove deletes a code, but only if it still points at matchID ("" removes a reservation).
func (r *Registry) Remove(code, matchID string) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if r.codes[code] == matchID {
		delete(r.codes, code)
	}
}
