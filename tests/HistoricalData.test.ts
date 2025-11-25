import { describe, it, expect, beforeEach } from "vitest"

type Buff32 = string
type Principal = string

interface Entry {
  "data-hash": Buff32
  description: string
  category: string
  version: string
  submitter: Principal
  timestamp: number
  archived: boolean
  metadata: string | null
}

interface HistoricalDataState {
  nextEntryId: number
  accessControlPrincipal: Principal | null
  entries: Map<number, Entry>
  entryByHash: Map<Buff32, number>
  categories: Set<string>
  owner: Principal
}

class HistoricalDataMock {
  state: HistoricalDataState = {
    nextEntryId: 1,
    accessControlPrincipal: null,
    entries: new Map(),
    entryByHash: new Map(),
    categories: new Set(),
    owner: "ST1OWNER",
  }
  blockHeight = 100
  caller = "ST1CONTRIBUTOR"
  isOwner = () => this.caller === this.state.owner
  isContributor = () =>
    this.state.accessControlPrincipal !== null ||
    this.caller === this.state.owner

  reset() {
    this.state = {
      nextEntryId: 1,
      accessControlPrincipal: null,
      entries: new Map(),
      entryByHash: new Map(),
      categories: new Set(),
      owner: "ST1OWNER",
    }
    this.blockHeight = 100
    this.caller = "ST1CONTRIBUTOR"
  }

  setAccessControl(control: Principal) {
    if (!this.isOwner()) return { ok: false, value: 100 }
    this.state.accessControlPrincipal = control
    return { ok: true, value: true }
  }

  registerCategory(category: string) {
    if (!this.isOwner()) return { ok: false, value: 100 }
    this.state.categories.add(category)
    return { ok: true, value: true }
  }

  submitEntry(
    dataHash: Buff32,
    description: string,
    category: string,
    version: string,
    metadata: string | null
  ) {
    if (!this.isContributor()) return { ok: false, value: 101 }
    if (dataHash.length !== 64) return { ok: false, value: 102 }
    if (description.length === 0 || description.length > 512)
      return { ok: false, value: 103 }
    if (!this.state.categories.has(category) && !this.isOwner())
      return { ok: false, value: 105 }
    if (version.length === 0 || version.length > 16)
      return { ok: false, value: 108 }
    if (metadata !== null && metadata.length > 1024)
      return { ok: false, value: 104 }
    if (this.state.entryByHash.has(dataHash))
      return { ok: false, value: 102 }

    const id = this.state.nextEntryId
    this.state.entries.set(id, {
      "data-hash": dataHash,
      description,
      category,
      version,
      submitter: this.caller,
      timestamp: this.blockHeight,
      archived: false,
      metadata: metadata ?? null,
    })
    this.state.entryByHash.set(dataHash, id)
    this.state.nextEntryId += 1
    return { ok: true, value: id }
  }

  getEntry(id: number): Entry | null {
    return this.state.entries.get(id) ?? null
  }

  getEntryByHash(hash: Buff32): number | null {
    return this.state.entryByHash.get(hash) ?? null
  }

  updateEntryDescription(id: number, newDescription: string) {
    if (!this.isContributor()) return { ok: false, value: 101 }
    const entry = this.state.entries.get(id)
    if (!entry) return { ok: false, value: 106 }
    if (entry.archived) return { ok: false, value: 107 }
    if (newDescription.length === 0 || newDescription.length > 512)
      return { ok: false, value: 103 }
    this.state.entries.set(id, { ...entry, description: newDescription, timestamp: ++this.blockHeight })
    return { ok: true, value: true }
  }

  archiveEntry(id: number) {
    if (!this.isContributor()) return { ok: false, value: 101 }
    const entry = this.state.entries.get(id)
    if (!entry) return { ok: false, value: 106 }
    if (entry.archived) return { ok: false, value: 107 }
    this.state.entries.set(id, { ...entry, archived: true, timestamp: ++this.blockHeight })
    return { ok: true, value: true }
  }

  submitNewVersion(
    oldHash: Buff32,
    newHash: Buff32,
    description: string,
    category: string,
    version: string,
    metadata: string | null
  ) {
    if (!this.isContributor()) return { ok: false, value: 101 }
    const oldId = this.state.entryByHash.get(oldHash)
    if (oldId === undefined) return { ok: false, value: 106 }
    const oldEntry = this.state.entries.get(oldId)
    if (!oldEntry || oldEntry.submitter !== this.caller)
      return { ok: false, value: 100 }
    if (newHash.length !== 64) return { ok: false, value: 102 }
    if (this.state.entryByHash.has(newHash)) return { ok: false, value: 102 }

    const newId = this.state.nextEntryId
    this.state.entries.set(newId, {
      "data-hash": newHash,
      description,
      category,
      version,
      submitter: this.caller,
      timestamp: ++this.blockHeight,
      archived: false,
      metadata: metadata ?? null,
    })
    this.state.entryByHash.set(newHash, newId)
    this.state.nextEntryId += 1
    return { ok: true, value: newId }
  }
}

describe("HistoricalData.clar - Core Repository Contract", () => {
  let contract: HistoricalDataMock

  beforeEach(() => {
    contract = new HistoricalDataMock()
    contract.reset()
    contract.caller = "ST1OWNER"
    contract.registerCategory("covid-19")
    contract.registerCategory("ebola")
    contract.setAccessControl("ST2ACCESS")
    contract.caller = "ST1CONTRIBUTOR"
  })

  it("allows owner to set access control", () => {
    contract.caller = "ST1OWNER"
    const result = contract.setAccessControl("ST2ACCESS")
    expect(result.ok).toBe(true)
    contract.caller = "ST3USER"
    expect(contract.isContributor()).toBe(true)
  })

  it("successfully submits a new entry", () => {
    const hash = "a".repeat(64)
    const result = contract.submitEntry(
      hash,
      "COVID-19 response lessons 2020",
      "covid-19",
      "1.0",
      JSON.stringify({ country: "Global", year: 2020 })
    )
    expect(result.ok).toBe(true)
    expect(result.value).toBe(1)

    const entry = contract.getEntry(1)
    expect(entry?.description).toBe("COVID-19 response lessons 2020")
    expect(entry?.category).toBe("covid-19")
    expect(entry?.submitter).toBe("ST1CONTRIBUTOR")
    expect(entry?.archived).toBe(false)
  })

  it("prevents duplicate data hash", () => {
    const hash = "b".repeat(64)
    contract.submitEntry(hash, "First", "covid-19", "1.0", null)
    const result = contract.submitEntry(hash, "Second", "covid-19", "2.0", null)
    expect(result.ok).toBe(false)
    expect(result.value).toBe(102)
  })

  it("rejects invalid description length", () => {
    const hash = "c".repeat(64)
    const longDesc = "x".repeat(513)
    const result = contract.submitEntry(hash, longDesc, "covid-19", "1.0", null)
    expect(result.ok).toBe(false)
    expect(result.value).toBe(103)
  })

  it("allows updating description of active entry", () => {
    const hash = "d".repeat(64)
    contract.submitEntry(hash, "Old desc", "covid-19", "1.0", null)
    const update = contract.updateEntryDescription(1, "Updated detailed description")
    expect(update.ok).toBe(true)
    const entry = contract.getEntry(1)
    expect(entry?.description).toBe("Updated detailed description")
  })

  it("prevents updating archived entry", () => {
    const hash = "e".repeat(64)
    contract.submitEntry(hash, "Test", "covid-19", "1.0", null)
    contract.archiveEntry(1)
    const result = contract.updateEntryDescription(1, "Cannot update")
    expect(result.ok).toBe(false)
    expect(result.value).toBe(107)
  })

  it("successfully archives an entry", () => {
    const hash = "f".repeat(64)
    contract.submitEntry(hash, "To archive", "ebola", "1.0", null)
    const result = contract.archiveEntry(1)
    expect(result.ok).toBe(true)
    const entry = contract.getEntry(1)
    expect(entry?.archived).toBe(true)
  })

  it("allows submitter to create new version", () => {
    const oldHash = "aa" + "a".repeat(62)
    const newHash = "bb" + "b".repeat(62)
    contract.submitEntry(oldHash, "v1", "covid-19", "1.0", null)
    const result = contract.submitNewVersion(
      oldHash,
      newHash,
      "Improved v2",
      "covid-19",
      "2.0",
      null
    )
    expect(result.ok).toBe(true)
    expect(result.value).toBe(2)
    expect(contract.getEntryByHash(newHash)).toBe(2)
  })

  it("rejects non-submitter from creating new version", () => {
    const oldHash = "cc" + "c".repeat(62)
    const newHash = "dd" + "d".repeat(62)
    contract.submitEntry(oldHash, "v1", "covid-19", "1.0", null)
    contract.caller = "ST3MALICIOUS"
    const result = contract.submitNewVersion(oldHash, newHash, "Fake", "covid-19", "2.0", null)
    expect(result.ok).toBe(false)
    expect(result.value).toBe(100)
  })

  it("enforces category registration", () => {
    const hash = "ee" + "e".repeat(62)
    const result = contract.submitEntry(hash, "Unknown cat", "unknown", "1.0", null)
    expect(result.ok).toBe(false)
    expect(result.value).toBe(105)
  })

  it("returns correct current id after multiple submissions", () => {
    const h1 = "11" + "1".repeat(62)
    const h2 = "22" + "2".repeat(62)
    contract.submitEntry(h1, "One", "covid-19", "1.0", null)
    contract.submitEntry(h2, "Two", "ebola", "1.0", null)
    expect(contract.state.nextEntryId).toBe(3)
  })
})