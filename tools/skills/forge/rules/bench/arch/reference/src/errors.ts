export class AppError extends Error {
    readonly status: number;
    readonly code: string;

    constructor(message: string, status: number, code: string) {
        super(message);
        this.name = this.constructor.name;
        this.status = status;
        this.code = code;
    }
}

export class ValidationError extends AppError {
    constructor(message: string) { super(message, 400, 'validation_error'); }
}

export class NotFoundError extends AppError {
    constructor(message: string) { super(message, 404, 'not_found'); }
}

export class ConflictError extends AppError {
    constructor(message: string) { super(message, 409, 'conflict'); }
}
