package rules

// Role is a player's secret role. Never send another player's role to a client.
type Role string

const (
	RoleSailor   Role = "sailor"
	RoleSaboteur Role = "saboteur"
)

// SaboteurCount is fixed for the MVP (R12).
const SaboteurCount = 1

// AssignRoles picks `saboteurs` saboteurs at random (Fisher-Yates over intn), always
// leaving at least one sailor. A non-empty `forced` user id (dev mode only, R11) is
// made a saboteur first. intn must return a value in [0, n).
func AssignRoles(userIDs []string, saboteurs int, forced string, intn func(int) int) map[string]Role {
	roles := make(map[string]Role, len(userIDs))
	pool := make([]string, 0, len(userIDs))
	for _, id := range userIDs {
		roles[id] = RoleSailor
		if id != forced {
			pool = append(pool, id)
		}
	}
	if saboteurs > len(userIDs)-1 {
		saboteurs = len(userIDs) - 1
	}
	if _, ok := roles[forced]; ok && forced != "" && saboteurs > 0 {
		roles[forced] = RoleSaboteur
		saboteurs--
	}
	for i := 0; i < saboteurs && i < len(pool); i++ {
		j := i + intn(len(pool)-i)
		pool[i], pool[j] = pool[j], pool[i]
		roles[pool[i]] = RoleSaboteur
	}
	return roles
}

// Teammates returns the other saboteurs for a saboteur, and nothing for a sailor
// (so both get the same message shape).
func Teammates(roles map[string]Role, userID string) []string {
	out := []string{}
	if roles[userID] != RoleSaboteur {
		return out
	}
	for id, r := range roles {
		if r == RoleSaboteur && id != userID {
			out = append(out, id)
		}
	}
	return out
}
