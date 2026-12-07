package herdr

import (
	"encoding/json"
	"io/fs"
	"os/exec"
	"regexp"
	"slices"
	"strings"
	"testing"
)

func TestFSHasTheMod(t *testing.T) {
	data, err := fs.ReadFile(FS(), "mod.json")
	if err != nil {
		t.Fatalf("reading mod.json: %v", err)
	}
	var mod struct {
		Title string `json:"title"`
	}
	if err := json.Unmarshal(data, &mod); err != nil {
		t.Fatalf("mod.json: %v", err)
	}
	if mod.Title != "Nearhost" {
		t.Errorf("mod.json title = %q, want Nearhost", mod.Title)
	}
	for _, name := range []string{"main.js", "api.js", "icons/logo.svg"} {
		if _, err := fs.Stat(FS(), name); err != nil {
			t.Errorf("%s is not embedded: %v", name, err)
		}
	}
}

// Every file of the mod that git tracks is embedded, and nothing else is: a
// file type added later must not be left out of the go:embed patterns.
func TestFSMatchesTheFolder(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git is not installed")
	}
	out, err := exec.Command("git", "ls-files", "mods/"+Name).Output()
	if err != nil {
		t.Skipf("not in a git checkout: %v", err)
	}
	var tracked []string
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		if line != "" {
			tracked = append(tracked, strings.TrimPrefix(line, "mods/"+Name+"/"))
		}
	}
	var embedded []string
	err = fs.WalkDir(FS(), ".", func(p string, d fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !d.IsDir() {
			embedded = append(embedded, p)
		}
		return nil
	})
	if err != nil {
		t.Fatal(err)
	}
	slices.Sort(tracked)
	slices.Sort(embedded)
	for _, f := range tracked {
		if !slices.Contains(embedded, f) {
			t.Errorf("%s is tracked in mods/%s but not embedded", f, Name)
		}
	}
	for _, f := range embedded {
		if !slices.Contains(tracked, f) {
			t.Errorf("%s is embedded but not tracked in mods/%s", f, Name)
		}
	}
}

// Herdr writes these into every mod folder for editors; they are not the mod's.
func TestFSLeavesOutHerdrFiles(t *testing.T) {
	for _, name := range []string{"gpui-kit.d.ts", "jsconfig.json"} {
		if _, err := fs.Stat(FS(), name); err == nil {
			t.Errorf("%s is embedded", name)
		}
	}
}

func TestVersionIsSemver(t *testing.T) {
	if !regexp.MustCompile(`^[0-9]+\.[0-9]+\.[0-9]+$`).MatchString(Version) {
		t.Errorf("Version = %q, want X.Y.Z", Version)
	}
}
