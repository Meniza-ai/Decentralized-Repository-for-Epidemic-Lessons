(define-constant ERR-NOT-AUTHORIZED u100)
(define-constant ERR-NOT-CONTRIBUTOR u101)
(define-constant ERR-INVALID-DATA-HASH u102)
(define-constant ERR-INVALID-DESCRIPTION u103)
(define-constant ERR-INVALID-METADATA u104)
(define-constant ERR-INVALID-CATEGORY u105)
(define-constant ERR-ENTRY-NOT-FOUND u106)
(define-constant ERR-ENTRY-ALREADY-ARCHIVED u107)
(define-constant ERR-INVALID-VERSION u108)
(define-constant ERR-UNEXPECTED-ERROR u999)

(define-constant CONTRACT-OWNER tx-sender)

(define-data-var next-entry-id uint u1)

(define-data-var access-control-principal (optional principal) none)

(define-map entries
  uint
  {
    data-hash: (buff 32),
    description: (string-utf8 512),
    category: (string-ascii 32),
    version: (string-ascii 16),
    submitter: principal,
    timestamp: uint,
    archived: bool,
    metadata: (optional (string-utf8 1024))
  }
)

(define-map entry-by-hash (buff 32) uint)

(define-map categories (string-ascii 32) bool)

(define-read-only (get-entry (id uint))
  (map-get? entries id)
)

(define-read-only (get-entry-by-hash (hash (buff 32)))
  (map-get? entry-by-hash hash)
)

(define-read-only (get-current-id)
  (ok (var-get next-entry-id))
)

(define-read-only (is-valid-category (category (string-ascii 32)))
  (map-get? categories category)
)

(define-private (is-contributor)
  (let ((access (var-get access-control-principal)))
    (match access
      ctrl (contract-call? ctrl has-role tx-sender "contributor")
      (is-eq tx-sender CONTRACT-OWNER)
    )
  )
)

(define-private (validate-data-hash (hash (buff 32)))
  (if (is-eq (len hash) u32)
      (ok true)
      (err ERR-INVALID-DATA-HASH))
)

(define-private (validate-description (desc (string-utf8 512)))
  (if (and (> (len desc) u0) (<= (len desc) u512))
      (ok true)
      (err ERR-INVALID-DESCRIPTION))
)

(define-private (validate-category (cat (string-ascii 32)))
  (if (or (is-valid-category cat) (is-eq tx-sender CONTRACT-OWNER))
      (ok true)
      (err ERR-INVALID-CATEGORY))
)

(define-private (validate-version (ver (string-ascii 16)))
  (if (and (> (len ver) u0) (<= (len ver) u16))
      (ok true)
      (err ERR-INVALID-VERSION))
)

(define-private (validate-metadata (meta (optional (string-utf8 1024))))
  (match meta
    value (if (<= (len value) u1024) (ok true) (err ERR-INVALID-METADATA))
    (ok true))
)

(define-public (set-access-control (control principal))
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (var-set access-control-principal (some control))
    (ok true)
  )
)

(define-public (register-category (category (string-ascii 32)))
  (begin
    (asserts! (is-eq tx-sender CONTRACT-OWNER) (err ERR-NOT-AUTHORIZED))
    (map-set categories category true)
    (ok true)
  )
)

(define-public (submit-entry
    (data-hash (buff 32))
    (description (string-utf8 512))
    (category (string-ascii 32))
    (version (string-ascii 16))
    (metadata (optional (string-utf8 1024))))
  (let (
    (entry-id (var-get next-entry-id))
    (existing-id (get-entry-by-hash data-hash))
   )
    (asserts! (is-contributor) (err ERR-NOT-CONTRIBUTOR))
    (try! (validate-data-hash data-hash))
    (try! (validate-description description))
    (try! (validate-category category))
    (try! (validate-version version))
    (try! (validate-metadata metadata))
    (asserts! (is-none existing-id) (err ERR-INVALID-DATA-HASH))
    (map-set entries entry-id
      {
        data-hash: data-hash,
        description: description,
        category: category,
        version: version,
        submitter: tx-sender,
        timestamp: block-height,
        archived: false,
        metadata: metadata
      }
    )
    (map-set entry-by-hash data-hash entry-id)
    (var-set next-entry-id (+ entry-id u1))
    (print {event: "entry-submitted", id: entry-id, hash: data-hash})
    (ok entry-id)
  )
)

(define-public (update-entry-description
    (id uint)
    (new-description (string-utf8 512)))
  (let ((entry (unwrap! (get-entry id) (err ERR-ENTRY-NOT-FOUND))))
    (asserts! (is-contributor) (err ERR-NOT-CONTRIBUTOR))
    (asserts! (not (get archived entry)) (err ERR-ENTRY-ALREADY-ARCHIVED))
    (try! (validate-description new-description))
    (map-set entries id (merge entry {description: new-description, timestamp: block-height}))
    (print {event: "entry-updated", id: id})
    (ok true)
  )
)

(define-public (update-entry-metadata
    (id uint)
    (new-metadata (optional (string-utf8 1024))))
  (let ((entry (unwrap! (get-entry id) (err ERR-ENTRY-NOT-FOUND))))
    (asserts! (is-contributor) (err ERR-NOT-CONTRIBUTOR))
    (asserts! (not (get archived entry)) (err ERR-ENTRY-ALREADY-ARCHIVED))
    (try! (validate-metadata new-metadata))
    (map-set entries id (merge entry {metadata: new-metadata, timestamp: block-height}))
    (ok true)
  )
)

(define-public (archive-entry (id uint))
  (let ((entry (unwrap! (get-entry id) (err ERR-ENTRY-NOT-FOUND))))
    (asserts! (is-contributor) (err ERR-NOT-CONTRIBUTOR))
    (asserts! (not (get archived entry)) (err ERR-ENTRY-ALREADY-ARCHIVED))
    (map-set entries id (merge entry {archived: true, timestamp: block-height}))
    (print {event: "entry-archived", id: id})
    (ok true)
  )
)

(define-public (submit-new-version
    (old-hash (buff 32))
    (new-hash (buff 32))
    (description (string-utf8 512))
    (category (string-ascii 32))
    (version (string-ascii 16))
    (metadata (optional (string-utf8 1024))))
  (let (
    (old-id (unwrap! (get-entry-by-hash old-hash) (err ERR-ENTRY-NOT-FOUND)))
    (old-entry (unwrap! (get-entry old-id) (err ERR-ENTRY-NOT-FOUND)))
    (new-id (var-get next-entry-id))
   )
    (asserts! (is-contributor) (err ERR-NOT-CONTRIBUTOR))
    (asserts! (is-eq (get submitter old-entry) tx-sender) (err ERR-NOT-AUTHORIZED))
    (try! (validate-data-hash new-hash))
    (try! (validate-description description))
    (try! (validate-category category))
    (try! (validate-version version))
    (try! (validate-metadata metadata))
    (asserts! (is-none (get-entry-by-hash new-hash)) (err ERR-INVALID-DATA-HASH))
    (map-set entries new-id
      {
        data-hash: new-hash,
        description: description,
        category: category,
        version: version,
        submitter: tx-sender,
        timestamp: block-height,
        archived: false,
        metadata: metadata
      }
    )
    (map-set entry-by-hash new-hash new-id)
    (var-set next-entry-id (+ new-id u1))
    (print {event: "new-version-submitted", old-id: old-id, new-id: new-id})
    (ok new-id)
  )
)